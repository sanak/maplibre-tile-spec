import type * as MapLibre from "maplibre-gl";
import type {
  LayerSpecification,
  LightSpecification,
  SkySpecification,
} from "maplibre-gl";
import { FileSource, PMTiles, Protocol } from "pmtiles";
import { PLATEAU_ATTRIBUTION, POSITRON_STYLE } from "./attribution";
import { LIGHTINGS, type Lighting } from "./lighting";

const PMTILES_URL = "./plateau-tokyo-3-wards.pmtiles";
const MANIFEST_URL = "./manifest.json";
const SOURCE = "plateau";
const LAYER = "plateau-buildings";
/** The layer name `convert.sh` gives the meshes, for archives whose metadata names none. */
const DEFAULT_SOURCE_LAYER = "plateau";

/**
 * The preview build of MapLibre GL JS in `public/vendor`, which has the `mesh` layer. It loads its
 * worker from beside itself, so it is imported where it is served instead of being bundled.
 */
function vendorUrl(file: string): string {
  return new URL(`vendor/${file}`, document.baseURI).href;
}
const maplibregl: typeof MapLibre = await import(
  /* @vite-ignore */ vendorUrl("maplibre-gl.mjs")
);
const css = document.createElement("link");
css.rel = "stylesheet";
css.href = vendorUrl("maplibre-gl.css");
document.head.append(css);

function element<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

const buildings = element<HTMLInputElement>("buildings");
const sunset = element<HTMLInputElement>("sunset");
const buildingCount = element<HTMLSpanElement>("building-count");
const fileInput = element<HTMLInputElement>("file");
const fileNote = element<HTMLParagraphElement>("file-note");
const stats = element<HTMLDivElement>("stats");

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

/** The archive the buildings come from: its source URL and the layer in its tiles. */
interface Archive {
  url: string;
  sourceLayer: string;
  /** Whether it is a file the visitor opened. */
  local: boolean;
}

async function sourceLayerOf(pmtiles: PMTiles): Promise<string> {
  const metadata = (await pmtiles.getMetadata()) as {
    vector_layers?: { id?: string }[];
  };
  return metadata.vector_layers?.[0]?.id ?? DEFAULT_SOURCE_LAYER;
}

// Without metadata, the archive's own credit stays out of the attribution, which already holds
// PLATEAU_ATTRIBUTION with its link.
const protocol = new Protocol({ metadata: false });
maplibregl.addProtocol("pmtiles", protocol.tile);

const map = new maplibregl.Map({
  container: "map",
  style: POSITRON_STYLE,
  center: [139.7671, 35.6812],
  zoom: 15,
  pitch: 60,
  bearing: -20,
  maxPitch: 85,
  canvasContextAttributes: { antialias: true },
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
if (import.meta.env.DEV) Object.assign(window, { plateauMap: map });

let archive: Archive = {
  url: `pmtiles://${new URL(PMTILES_URL, location.href).href}`,
  sourceLayer: DEFAULT_SOURCE_LAYER,
  local: false,
};

function lighting(): Lighting {
  return LIGHTINGS[sunset.checked ? "sunset" : "day"];
}

function meshColor(l: Lighting): unknown {
  return ["match", ["get", "part"], "roof", l.roofColor, l.wallColor];
}

/** Adds the buildings under the base map's labels, replacing those of an earlier archive. */
function addBuildings(): void {
  if (map.getLayer(LAYER)) map.removeLayer(LAYER);
  if (map.getSource(SOURCE)) map.removeSource(SOURCE);
  map.addSource(SOURCE, { type: "vector", url: archive.url, encoding: "mlt" });
  const firstLabel = map
    .getStyle()
    .layers.find((layer) => layer.type === "symbol")?.id;
  const layer = {
    id: LAYER,
    type: "mesh",
    source: SOURCE,
    "source-layer": archive.sourceLayer,
    minzoom: 11,
    layout: { visibility: buildings.checked ? "visible" : "none" },
    paint: { "mesh-color": meshColor(lighting()) },
  };
  map.addLayer(layer as unknown as LayerSpecification, firstLabel);
}

/** The light and sky are part of the style, so they are set again after every style load. */
function applyLighting(): void {
  const l = lighting();
  map.setLight(l.light as LightSpecification);
  map.setSky(l.sky as SkySpecification);
  if (map.getLayer(LAYER))
    map.setPaintProperty(LAYER, "mesh-color", meshColor(l));
}

/** The last tile error of the default archive, which the stats keep showing. */
let tileError: string | undefined;

function showStats(): void {
  if (tileError) {
    stats.textContent = tileError;
    return;
  }
  const zoom = `z${map.getZoom().toFixed(1)}`;
  if (!map.getLayer(LAYER) || !buildings.checked) {
    stats.textContent = zoom;
    return;
  }
  const parts = map.queryRenderedFeatures({ layers: [LAYER] }).length;
  stats.textContent = `${zoom} · ${parts.toLocaleString("en")} mesh features in view`;
}

map.on("style.load", () => {
  addBuildings();
  applyLighting();
});
map.on("idle", showStats);
map.on("error", (event) => {
  console.error(event.error ?? event);
  if ((event as { sourceId?: string }).sourceId !== SOURCE) return;
  const message = `Could not draw these tiles: ${event.error?.message ?? "unknown error"}`;
  if (!archive.local) {
    tileError = message;
    stats.textContent = message;
    return;
  }
  fileNote.textContent = message;
  fileNote.classList.add("error");
});
void loadManifestCount();

buildings.addEventListener("change", () => {
  map.setLayoutProperty(
    LAYER,
    "visibility",
    buildings.checked ? "visible" : "none",
  );
  showStats();
});
sunset.addEventListener("change", applyLighting);

element<HTMLButtonElement>("open-file").addEventListener("click", () =>
  fileInput.click(),
);
fileInput.addEventListener("change", async () => {
  const file = fileInput.files?.[0];
  if (!file) return;
  fileNote.classList.remove("error");
  try {
    const local = new PMTiles(new FileSource(file));
    const header = await local.getHeader();
    protocol.add(local);
    tileError = undefined;
    archive = {
      url: `pmtiles://${file.name}`,
      sourceLayer: await sourceLayerOf(local),
      local: true,
    };
    addBuildings();
    buildingCount.textContent = "—";
    fileNote.textContent = `${file.name} · read in your browser, never uploaded.`;
    map.flyTo({
      center: [
        (header.minLon + header.maxLon) / 2,
        (header.minLat + header.maxLat) / 2,
      ],
      zoom: Math.max(15, header.minZoom),
    });
  } catch (error) {
    console.error(error);
    fileNote.textContent = "This file is not a PMTiles archive.";
    fileNote.classList.add("error");
  }
});
