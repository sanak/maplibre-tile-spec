import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { openArchive, type TileArchive } from "./archive";
import { PLATEAU_ATTRIBUTION, POSITRON_STYLE } from "./attribution";
import { LIGHTINGS, type LightingName } from "./lighting";
import { type MeshLayerStats, PlateauMeshLayer } from "./meshLayer";
import { archiveHasMeshes } from "./meshTile";

const PMTILES_URL = "./plateau-tokyo-3-wards.pmtiles";
const MANIFEST_URL = "./manifest.json";

function element<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

const buildings = element<HTMLInputElement>("buildings");
const sunset = element<HTMLInputElement>("sunset");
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

/** The sky is part of the style, so it is set again after every style load. */
function applyLighting(map: maplibregl.Map, layer: PlateauMeshLayer): void {
  const name: LightingName = sunset.checked ? "sunset" : "day";
  layer.setLighting(name);
  map.setSky(LIGHTINGS[name].sky);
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

  // The first style load may come while the archive is opening, before onStyle listens.
  // map.isStyleLoaded() cannot tell: it also waits for every source's tiles.
  const firstStyle = new Promise<void>((resolve) =>
    map.once("style.load", () => resolve()),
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

  const onStyle = () => {
    if (!map.getLayer(layer.id)) map.addLayer(layer);
    applyLighting(map, layer);
  };
  map.on("style.load", onStyle);
  void firstStyle.then(onStyle);

  buildings.addEventListener("change", () =>
    layer.setVisible(buildings.checked),
  );
  sunset.addEventListener("change", () => applyLighting(map, layer));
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
      // A valid PMTiles of other tiles opens fine, so look for meshes before switching.
      if (!(await archiveHasMeshes(local))) throw new Error("no Meshes tiles");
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
