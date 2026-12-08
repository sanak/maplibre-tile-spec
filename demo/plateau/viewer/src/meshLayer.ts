import maplibregl, {
  type CustomLayerInterface,
  type CustomRenderMethodInput,
  type Map as MaplibreMap,
} from "maplibre-gl";
import {
  AmbientLight,
  BufferAttribute,
  BufferGeometry,
  Camera,
  DirectionalLight,
  Group,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  Scene,
  WebGLRenderer,
} from "three";
import type { TileArchive } from "./archive";
import { buildTileMeshes, type TileKey, type TileMeshes } from "./meshTile";
import { TileCache } from "./tileCache";
import { drawable, selectTiles, tileKeyString } from "./tileSelection";

export interface MeshLayerStats {
  minZoom: number;
  maxZoom: number;
  tiles: number;
  triangles: number;
  decodeMsPerTile: number;
}

const WHITE = 0xf4f2ee;
/** Tint by tile zoom, as the panel legend shows it. */
const LOD_COLORS: Record<number, number> = {
  16: 0xf2a679,
  15: 0x8cc792,
  14: 0x7fa7e0,
};
const LOW_ZOOM_COLOR = 0xc39be0;

interface DrawnTile {
  tile: TileMeshes;
  mesh: Mesh;
}

function mercatorOfTile(k: TileKey): [number, number] {
  const n = 2 ** k.z;
  return [k.x / n, k.y / n];
}

/** Draws MLT `Meshes` tiles with three.js in MapLibre's GL context. */
export class PlateauMeshLayer implements CustomLayerInterface {
  readonly id = "plateau-meshes";
  readonly type = "custom" as const;
  readonly renderingMode = "3d" as const;

  private map?: MaplibreMap;
  private renderer?: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new Camera();
  private readonly group = new Group();
  private readonly drawn = new Map<string, DrawnTile>();
  private readonly white: MeshLambertMaterial;
  private readonly tints = new Map<number, MeshLambertMaterial>();
  private cache!: TileCache<TileMeshes>;
  private lodTint = false;
  private decodeMs = 0;
  private decoded = 0;
  private lastStats = 0;

  constructor(
    private archive: TileArchive,
    private readonly onStats: (s: MeshLayerStats) => void,
  ) {
    this.white = this.material(WHITE);
    for (const z of [16, 15, 14, 13]) {
      this.tints.set(z, this.material(LOD_COLORS[z] ?? LOW_ZOOM_COLOR));
    }
    this.scene.add(this.group);
    this.scene.add(new AmbientLight(0xffffff, 1.1));
    const sun = new DirectionalLight(0xffffff, 2.2);
    // From the south-east and above, in east, north, up.
    sun.position.set(0.5, -0.6, 1);
    this.scene.add(sun);
    this.resetCache();
  }

  onAdd(map: MaplibreMap, gl: WebGLRenderingContext | WebGL2RenderingContext) {
    this.map = map;
    this.renderer = new WebGLRenderer({
      canvas: map.getCanvas(),
      context: gl,
      antialias: true,
    });
    this.renderer.autoClear = false;
  }

  onRemove() {
    this.clearDrawn();
    this.renderer?.dispose();
  }

  setArchive(archive: TileArchive): void {
    this.archive = archive;
    this.clearDrawn();
    this.resetCache();
    this.map?.triggerRepaint();
  }

  setVisible(on: boolean): void {
    this.group.visible = on;
    this.map?.triggerRepaint();
  }

  setLodTint(on: boolean): void {
    this.lodTint = on;
    for (const d of this.drawn.values())
      d.mesh.material = this.materialFor(d.tile.key);
    this.map?.triggerRepaint();
  }

  render(_gl: unknown, args: CustomRenderMethodInput): void {
    const map = this.map;
    const renderer = this.renderer;
    if (!map || !renderer) return;

    const main = args.defaultProjectionData.mainMatrix;
    const center = maplibregl.MercatorCoordinate.fromLngLat(map.getCenter());
    const cameraPos = maplibregl.MercatorCoordinate.fromLngLat(
      map.transform.getCameraLngLat(),
      map.transform.getCameraAltitude(),
    );
    const origin: [number, number] = [center.x, center.y];
    const originMetre = center.meterInMercatorCoordinateUnits();

    const wanted = selectTiles({
      zoom: map.getZoom(),
      camera: [cameraPos.x, cameraPos.y, cameraPos.z],
      center: origin,
      frustum: main,
      dataBounds: this.dataBounds(),
      minZoom: Math.max(11, this.archive.minZoom),
      maxZoom: Math.min(16, this.archive.maxZoom),
    });
    this.cache.request(wanted);
    const draw = drawable(wanted, (k) => this.cache.get(k) !== undefined);
    this.cache.retain([...wanted, ...draw]);

    const visible = new Set<string>();
    for (const k of draw) {
      const tile = this.cache.get(k);
      if (!tile) continue;
      const id = tileKeyString(k);
      visible.add(id);
      const d = this.drawn.get(id) ?? this.addTile(id, tile);
      d.mesh.visible = true;
      this.placeTile(d, origin, originMetre);
    }
    for (const [id, d] of this.drawn) {
      if (visible.has(id)) continue;
      if (this.cache.get(d.tile.key) === undefined) this.removeTile(id);
      else d.mesh.visible = false;
    }

    // The scene is in metres east, north and up of the map centre. Its move into mercator
    // (y south) is done here in float64, so the GPU only sees coordinates of about 1. The
    // y flip lives here, not in the meshes: mainMatrix flips y too, and three.js only
    // reverses its front faces for a mesh whose own matrix mirrors.
    this.camera.projectionMatrix = new Matrix4()
      .fromArray(Array.from(main))
      .multiply(new Matrix4().makeTranslation(origin[0], origin[1], 0))
      .multiply(
        new Matrix4().makeScale(originMetre, -originMetre, originMetre),
      );
    this.camera.projectionMatrixInverse
      .copy(this.camera.projectionMatrix)
      .invert();
    renderer.resetState();
    renderer.render(this.scene, this.camera);
    this.reportStats(visible);
  }

  private dataBounds(): [number, number, number, number] {
    const [w, s, e, n] = this.archive.bounds;
    const nw = maplibregl.MercatorCoordinate.fromLngLat([w, n]);
    const se = maplibregl.MercatorCoordinate.fromLngLat([e, s]);
    return [nw.x, nw.y, se.x, se.y];
  }

  private resetCache(): void {
    this.decodeMs = 0;
    this.decoded = 0;
    const archive = this.archive;
    this.cache = new TileCache<TileMeshes>(async (k) => {
      const data = await archive.getTile(k);
      if (!data) return undefined;
      const t0 = performance.now();
      const tile = buildTileMeshes(data, k);
      this.decodeMs += performance.now() - t0;
      this.decoded++;
      return tile.mesh.triangleCount > 0 ? tile : undefined;
    });
    this.cache.onLoad = () => this.map?.triggerRepaint();
  }

  private material(color: number): MeshLambertMaterial {
    return new MeshLambertMaterial({ color });
  }

  private materialFor(k: TileKey): MeshLambertMaterial {
    if (!this.lodTint) return this.white;
    return this.tints.get(Math.max(13, k.z)) as MeshLambertMaterial;
  }

  private addTile(id: string, tile: TileMeshes): DrawnTile {
    const { positions, indices } = tile.mesh;
    const indexed = new BufferGeometry();
    indexed.setAttribute("position", new BufferAttribute(positions, 3));
    indexed.setIndex(new BufferAttribute(indices, 1));
    // Flat shading: every triangle gets its own vertices and normal.
    const geometry = indexed.toNonIndexed();
    indexed.dispose();
    geometry.computeVertexNormals();

    const mesh = new Mesh(geometry, this.materialFor(tile.key));
    mesh.matrixAutoUpdate = false;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    const d = { tile, mesh };
    this.drawn.set(id, d);
    return d;
  }

  private removeTile(id: string): void {
    const d = this.drawn.get(id);
    if (!d) return;
    this.group.remove(d.mesh);
    d.mesh.geometry.dispose();
    this.drawn.delete(id);
  }

  private clearDrawn(): void {
    for (const id of [...this.drawn.keys()]) this.removeTile(id);
  }

  private placeTile(
    d: DrawnTile,
    origin: [number, number],
    originMetre: number,
  ): void {
    const [x0, y0] = mercatorOfTile(d.tile.key);
    const n = 2 ** d.tile.key.z;
    const centre = new maplibregl.MercatorCoordinate(
      x0 + 0.5 / n,
      y0 + 0.5 / n,
      0,
    );
    // Metres at the tile centre against metres at the map centre: about 1.
    const r = centre.meterInMercatorCoordinateUnits() / originMetre;
    // Tile ENU metres -> scene ENU metres, both right-handed.
    d.mesh.matrix
      .makeTranslation(
        (x0 - origin[0]) / originMetre,
        -(y0 - origin[1]) / originMetre,
        0,
      )
      .multiply(new Matrix4().makeScale(r, r, r));
    d.mesh.matrixWorld.copy(d.mesh.matrix);
  }

  private reportStats(visible: Set<string>): void {
    const now = performance.now();
    if (now - this.lastStats < 500) return;
    this.lastStats = now;
    let minZoom = Number.POSITIVE_INFINITY;
    let maxZoom = Number.NEGATIVE_INFINITY;
    let triangles = 0;
    for (const id of visible) {
      const d = this.drawn.get(id);
      if (!d) continue;
      minZoom = Math.min(minZoom, d.tile.key.z);
      maxZoom = Math.max(maxZoom, d.tile.key.z);
      triangles += d.tile.mesh.triangleCount;
    }
    this.onStats({
      minZoom,
      maxZoom,
      tiles: visible.size,
      triangles,
      decodeMsPerTile: this.decoded ? this.decodeMs / this.decoded : 0,
    });
  }
}
