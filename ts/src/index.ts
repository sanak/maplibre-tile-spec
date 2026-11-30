export { default as decodeTile } from "./mltDecoder.ts";
export { encodeTile } from "./encoding/mltEncoder.ts";
export { default as FeatureTable, type FeatureTableV2Meta } from "./vector/featureTable.ts";
export { GeometryVector } from "./vector/geometry/geometryVector.ts";
export { GpuVector } from "./vector/geometry/gpuVector.ts";
export { default as GeometryScaling } from "./decoding/geometryScaling.ts";
export { GEOMETRY_TYPE } from "./vector/geometry/geometryType.ts";
export type { TileSetMetadata } from "./metadata/tileset/tilesetMetadata.ts";
export type { Geometry } from "./vector/geometry/geometryVector.ts";
export type { Feature } from "./vector/featureTable.ts";
export type { MapEncodingOptions } from "./encoding/mapPropertyEncoder.ts";
export type {
    EncodeOptions,
    Feature as FeatureInput,
    FeatureGeometry,
    Layer,
    Position,
    PropertyType,
    PropertyValue,
    StringEncoding,
} from "./encoding/mltEncoder.ts";

export {
    columnValue,
    type DecodeTileColumnsOptions,
    decodeTileColumns,
    type HeightMode,
    type MltColumnLayer,
    type MltColumnScalar,
    type MltColumnTile,
    type MltGeometryColumns,
    type MltGeometryLayout,
    MltGeometryType,
    type MltHeightMode,
    type MltIdColumn,
    type MltMValueColumn,
    type MltMValueScope,
    type MltMValueSlice,
    type MltNestedColumn,
    type MltPropertyColumn,
    type MltScalarMValueColumn,
    type MltScalarPropertyColumn,
    type MltStringMValueColumn,
    type MltStringPropertyColumn,
    mValueSlice,
    toElevation,
} from "./columns.ts";

export {
    featureGeometry,
    geometryStart,
    geometryStarts,
    isMeshes,
    isTrianglesOnly,
    lineStart,
    type MltFeatureGeometry,
    type MltGeometryStarts,
    type MltLineGeometry,
    type MltMeshGeometry,
    type MltPointGeometry,
    type MltPolygonGeometry,
    type MltPolygonRings,
    type MltVertexRun,
    meshTriangles,
} from "./featureGeometry.ts";

export {
    type DecodeTileOptions,
    decodeTile3D,
    decodeVectorTile,
    MltFeature,
    MltFeature3D,
    MltLayer,
    MltLayer3D,
    MltPoint,
    type MltTile,
    type MltTile3D,
    type Position3D,
} from "./vectorTile.ts";

export { type MltGeoJsonFeature, tileGeoJson } from "./geojson.ts";
