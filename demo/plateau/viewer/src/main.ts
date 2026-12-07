import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { openArchive, type TileArchive } from "./archive";
import {
  MAPTERHORN_ATTRIBUTION,
  MAPTERHORN_MAX_ZOOM,
  MAPTERHORN_TILES,
  PLATEAU_ATTRIBUTION,
  POSITRON_STYLE,
} from "./attribution";
import { type MeshLayerStats, PlateauMeshLayer } from "./meshLayer";

const PMTILES_URL = "./plateau-tokyo-3-wards.pmtiles";
const MANIFEST_URL = "./manifest.json";
const TERRAIN_SOURCE = "mapterhorn";

function element<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

const buildings = element<HTMLInputElement>("buildings");
const terrain = element<HTMLInputElement>("terrain");
const lodTint = element<HTMLInputElement>("lod-tint");
const legend = element<HTMLDivElement>("lod-legend");
const buildingCount = element<HTMLSpanElement>("building-count");
const fileInput = element<HTMLInputElement>("file");
const fileNote = element<HTMLParagraphElement>("file-note");
const stats = element<HTMLDivElement>("stats");

function showStats(s: MeshLayerStats): void {
  if (s.tiles === 0) {
    stats.textContent = "No mesh tiles in view";
    return;
  }
  const zooms =
    s.minZoom === s.maxZoom ? `z${s.minZoom}` : `z${s.minZoom}–${s.maxZoom}`;
  stats.textContent = `${zooms} · ${s.tiles} tiles · ${s.triangles.toLocaleString("en")} triangles · mlt-wasm decode ${s.decodeMsPerTile.toFixed(1)} ms/tile`;
}

async function loadManifestCount(): Promise<void> {
  try {
    const manifest = await (await fetch(MANIFEST_URL)).json();
    buildingCount.textContent = Number(
      manifest.counts.buildings,
    ).toLocaleString("en");
  } catch {
    buildingCount.textContent = "—";
  }
}

function setTerrain(
  map: maplibregl.Map,
  layer: PlateauMeshLayer,
  on: boolean,
): void {
  map.setTerrain(on ? { source: TERRAIN_SOURCE } : null);
  layer.setTerrain(on);
}

async function main(): Promise<void> {
  const map = new maplibregl.Map({
    container: "map",
    style: POSITRON_STYLE,
    center: [139.7671, 35.6812],
    zoom: 15,
    pitch: 60,
    bearing: -20,
    maxPitch: 85,
    attributionControl: false,
  });
  map.addControl(
    new maplibregl.NavigationControl({ visualizePitch: true }),
    "top-right",
  );
  map.addControl(
    new maplibregl.AttributionControl({
      compact: false,
      customAttribution: PLATEAU_ATTRIBUTION,
    }),
    "bottom-right",
  );

  let archive: TileArchive;
  try {
    archive = await openArchive(new URL(PMTILES_URL, location.href).href);
  } catch (error) {
    stats.textContent = "Could not open the PLATEAU tiles";
    console.error(error);
    return;
  }
  void loadManifestCount();
  const layer = new PlateauMeshLayer(archive, showStats);
  if (import.meta.env.DEV)
    Object.assign(window, { plateauLayer: layer, plateauMap: map });

  map.on("style.load", () => {
    map.addSource(TERRAIN_SOURCE, {
      type: "raster-dem",
      tiles: [MAPTERHORN_TILES],
      maxzoom: MAPTERHORN_MAX_ZOOM,
      attribution: MAPTERHORN_ATTRIBUTION,
      tileSize: 512,
      encoding: "terrarium",
    });
    map.addLayer(layer);
    setTerrain(map, layer, terrain.checked);
  });

  buildings.addEventListener("change", () =>
    layer.setVisible(buildings.checked),
  );
  terrain.addEventListener("change", () =>
    setTerrain(map, layer, terrain.checked),
  );
  lodTint.addEventListener("change", () => {
    legend.hidden = !lodTint.checked;
    layer.setLodTint(lodTint.checked);
  });

  element<HTMLButtonElement>("open-file").addEventListener("click", () =>
    fileInput.click(),
  );
  fileInput.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    fileNote.classList.remove("error");
    try {
      const local = await openArchive(file);
      layer.setArchive(local);
      buildingCount.textContent = "—";
      fileNote.textContent = `${file.name} · read in your browser, never uploaded.`;
      const [w, s, e, n] = local.bounds;
      map.flyTo({
        center: [(w + e) / 2, (s + n) / 2],
        zoom: Math.max(15, local.minZoom),
      });
    } catch (error) {
      console.error(error);
      fileNote.textContent = "This file has no MLT Meshes tiles.";
      fileNote.classList.add("error");
    }
  });
}

void main();
