/** The PLATEAU credit, in the wording its site policy asks for, with the changes made. */
export const PLATEAU_ATTRIBUTION =
  '「<a href="https://www.mlit.go.jp/plateau/open-data/" target="_blank" rel="noopener">3D都市モデル(Project PLATEAU)千代田区・中央区・港区(2025年度)</a>」(国土交通省)を加工して作成(加工内容: mlt convert による MLT v2 メッシュタイル化と簡略化)';

export const POSITRON_STYLE = "https://tiles.openfreemap.org/styles/positron";
/**
 * Mapterhorn terrain, as its TileJSON (https://tiles.mapterhorn.com/tilejson.json) describes
 * it, plus the maxzoom it leaves out: Tokyo has tiles up to z16, and without a maxzoom
 * MapLibre asks for tiles up to z22 that do not exist.
 */
export const MAPTERHORN_TILES = "https://tiles.mapterhorn.com/{z}/{x}/{y}.webp";
export const MAPTERHORN_MAX_ZOOM = 16;
export const MAPTERHORN_ATTRIBUTION =
  '<a href="https://mapterhorn.com/attribution" target="_blank" rel="noopener">© Mapterhorn</a>';
