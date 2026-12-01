//! A glTF 2.0 file, `.glb` or `.gltf`, read into the city model: each node with a mesh one object, each of its triangles one polygon.
//!
//! glTF names no CRS, so its positions are placed in the CRS that `--crs` names: turned from glTF's
//! `+Y` up to `+Z` up unless `--up-axis z`, then moved by `--origin`.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;

use anyhow::{Context as _, Result as AnyResult, bail, ensure};
use serde::Deserialize;
use serde_json::Value;

use super::model::{Lod, OwnedPolygon, Part, Rings, Semantic, SourceDocument, SourceObject};

/// The magic of a binary glTF file, `glTF`.
const GLB_MAGIC: &[u8; 4] = b"glTF";
const CHUNK_JSON: u32 = 0x4E4F_534A;
const CHUNK_BIN: u32 = 0x004E_4942;
/// The primitive modes convert reads: triangles, a triangle strip and a triangle fan.
const TRIANGLES: u32 = 4;
const TRIANGLE_STRIP: u32 = 5;
const TRIANGLE_FAN: u32 = 6;
/// The deepest node hierarchy read, which also stops a cycle of nodes.
const MAX_DEPTH: usize = 256;
/// A column-major 4x4 matrix, as glTF stores it.
type Matrix = [f64; 16];
const IDENTITY: Matrix = [
    1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0,
];

/// Where a glTF file's positions lie in the CRS of the input.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Placement {
    /// Added to every position once it is `+Z` up, in units of the CRS.
    pub origin: [f64; 3],
    /// Whether the file is already `+Z` up, rather than glTF's `+Y` up.
    pub z_up: bool,
}

impl Default for Placement {
    fn default() -> Self {
        Self {
            origin: [0.0; 3],
            z_up: false,
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Gltf {
    #[serde(default)]
    extensions_required: Vec<String>,
    #[serde(default)]
    buffers: Vec<Buffer>,
    #[serde(default)]
    buffer_views: Vec<BufferView>,
    #[serde(default)]
    accessors: Vec<Accessor>,
    #[serde(default)]
    meshes: Vec<Mesh>,
    #[serde(default)]
    materials: Vec<Material>,
    #[serde(default)]
    nodes: Vec<Node>,
    #[serde(default)]
    scenes: Vec<Scene>,
    scene: Option<usize>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Buffer {
    uri: Option<String>,
    byte_length: usize,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BufferView {
    buffer: usize,
    #[serde(default)]
    byte_offset: usize,
    byte_length: usize,
    byte_stride: Option<usize>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Accessor {
    buffer_view: Option<usize>,
    #[serde(default)]
    byte_offset: usize,
    component_type: u32,
    #[serde(default)]
    normalized: bool,
    count: usize,
    #[serde(rename = "type")]
    kind: String,
    sparse: Option<Value>,
}

#[derive(Deserialize)]
struct Mesh {
    name: Option<String>,
    primitives: Vec<Primitive>,
}

#[derive(Deserialize)]
struct Primitive {
    attributes: HashMap<String, usize>,
    indices: Option<usize>,
    material: Option<usize>,
    mode: Option<u32>,
}

#[derive(Deserialize)]
struct Material {
    name: Option<String>,
}

#[derive(Deserialize)]
struct Node {
    name: Option<String>,
    mesh: Option<usize>,
    #[serde(default)]
    children: Vec<usize>,
    matrix: Option<Matrix>,
    translation: Option<[f64; 3]>,
    rotation: Option<[f64; 4]>,
    scale: Option<[f64; 3]>,
    extras: Option<Value>,
}

#[derive(Deserialize)]
struct Scene {
    #[serde(default)]
    nodes: Vec<usize>,
}

/// Reads the glTF file at `path`, its external buffers relative to it, placed by `placement`.
pub fn parse(path: &Path, placement: &Placement) -> AnyResult<SourceDocument> {
    let bytes = fs::read(path)?;
    let (json, bin) = if bytes.starts_with(GLB_MAGIC) {
        split_glb(&bytes)?
    } else {
        (bytes.as_slice(), None)
    };
    let gltf: Gltf = serde_json::from_slice(json).context("reading the glTF JSON")?;
    if let Some(extension) = gltf
        .extensions_required
        .iter()
        .find(|e| !reads_extension(e))
    {
        bail!(
            "the file requires the glTF extension {extension}, which convert does not read; \
             export it without that extension first, such as without mesh compression"
        );
    }
    let dir = path.parent().unwrap_or(Path::new("."));
    let buffers = gltf
        .buffers
        .iter()
        .enumerate()
        .map(|(i, b)| load_buffer(i, b, bin, dir))
        .collect::<AnyResult<Vec<_>>>()?;
    let file = File {
        gltf: &gltf,
        buffers,
    };
    let mut city_objects = Vec::new();
    let mut stack: Vec<(usize, Matrix, usize)> = file
        .roots()?
        .into_iter()
        .rev()
        .map(|n| (n, IDENTITY, 0))
        .collect();
    while let Some((index, parent, depth)) = stack.pop() {
        ensure!(
            depth < MAX_DEPTH,
            "the glTF nodes nest more than {MAX_DEPTH} deep, or form a cycle"
        );
        let node = gltf
            .nodes
            .get(index)
            .with_context(|| format!("the glTF names node {index}, which it lacks"))?;
        let world = multiply(&parent, &node.local());
        if let Some(mesh) = node.mesh
            && let Some(object) = file.object(node, mesh, &world, placement)?
        {
            city_objects.push(object);
        }
        for &child in node.children.iter().rev() {
            stack.push((child, world, depth + 1));
        }
    }
    Ok(SourceDocument {
        crs: None,
        lon_first: true,
        city_objects,
    })
}

/// Whether a required extension leaves positions and indices readable: quantized positions, or only materials and textures.
fn reads_extension(name: &str) -> bool {
    name == "KHR_mesh_quantization"
        || name.starts_with("KHR_materials_")
        || name.starts_with("KHR_texture_")
}

/// The JSON chunk and the binary chunk, if any, of a GLB file.
fn split_glb(bytes: &[u8]) -> AnyResult<(&[u8], Option<&[u8]>)> {
    let word = |at: usize| -> AnyResult<u32> {
        let b = bytes
            .get(at..at + 4)
            .context("the GLB file ends inside its header")?;
        Ok(u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
    };
    let version = word(4)?;
    ensure!(
        version == 2,
        "the GLB file is glTF version {version}, but convert reads version 2"
    );
    let length = usize::try_from(word(8)?)?.min(bytes.len());
    let (mut json, mut bin) = (None, None);
    let mut at = 12;
    while at + 8 <= length {
        let size = usize::try_from(word(at)?)?;
        let kind = word(at + 4)?;
        let data = bytes
            .get(at + 8..at + 8 + size)
            .context("a GLB chunk runs past the end of the file")?;
        match kind {
            CHUNK_JSON if json.is_none() => json = Some(data),
            CHUNK_BIN if bin.is_none() => bin = Some(data),
            _ => {}
        }
        at += 8 + size;
    }
    Ok((json.context("the GLB file has no JSON chunk")?, bin))
}

/// The bytes of buffer `index`: the GLB binary chunk, a `data:` URI or a file next to the glTF.
fn load_buffer(
    index: usize,
    buffer: &Buffer,
    bin: Option<&[u8]>,
    dir: &Path,
) -> AnyResult<Vec<u8>> {
    let bytes = match buffer.uri.as_deref() {
        None => bin
            .with_context(|| {
                format!("buffer {index} has no URI, but the file has no GLB binary chunk")
            })?
            .to_vec(),
        Some(uri) if uri.starts_with("data:") => {
            let (_, data) = uri
                .split_once(";base64,")
                .with_context(|| format!("buffer {index} is a data URI without base64 data"))?;
            decode_base64(data).with_context(|| format!("decoding buffer {index}"))?
        }
        Some(uri) => {
            let path = dir.join(percent_decode(uri));
            fs::read(&path)
                .with_context(|| format!("reading buffer {index} from {}", path.display()))?
        }
    };
    ensure!(
        bytes.len() >= buffer.byte_length,
        "buffer {index} holds {} bytes, but the glTF names {}",
        bytes.len(),
        buffer.byte_length
    );
    Ok(bytes)
}

/// A glTF document with its buffers loaded.
struct File<'a> {
    gltf: &'a Gltf,
    buffers: Vec<Vec<u8>>,
}

impl File<'_> {
    /// The nodes of the default scene, or of the first, or, without scenes, those that are no node's child.
    fn roots(&self) -> AnyResult<Vec<usize>> {
        let gltf = self.gltf;
        if !gltf.scenes.is_empty() {
            let index = gltf.scene.unwrap_or(0);
            let scene = gltf
                .scenes
                .get(index)
                .with_context(|| format!("the glTF names scene {index}, which it lacks"))?;
            return Ok(scene.nodes.clone());
        }
        let children: HashSet<usize> = gltf
            .nodes
            .iter()
            .flat_map(|n| &n.children)
            .copied()
            .collect();
        Ok((0..gltf.nodes.len())
            .filter(|i| !children.contains(i))
            .collect())
    }

    /// The object of `node`, which draws mesh `mesh` with the transform `world`, or `None` if it has no triangle.
    fn object(
        &self,
        node: &Node,
        mesh: usize,
        world: &Matrix,
        placement: &Placement,
    ) -> AnyResult<Option<SourceObject>> {
        let gltf = self.gltf;
        let mesh_def = gltf
            .meshes
            .get(mesh)
            .with_context(|| format!("the glTF names mesh {mesh}, which it lacks"))?;
        let mirrored = determinant(world) < 0.0;
        let mut polygons = Vec::new();
        for primitive in &mesh_def.primitives {
            let mode = primitive.mode.unwrap_or(TRIANGLES);
            if !matches!(mode, TRIANGLES | TRIANGLE_STRIP | TRIANGLE_FAN) {
                continue;
            }
            let semantic = primitive
                .material
                .and_then(|m| gltf.materials.get(m))
                .and_then(|m| m.name.as_deref())
                .and_then(semantic_of_material);
            let part = match semantic {
                Some(Semantic::Hidden) => continue,
                Some(Semantic::Seen(part)) => Some(part),
                None => None,
            };
            let position = *primitive
                .attributes
                .get("POSITION")
                .context("a glTF mesh primitive has no POSITION")?;
            let positions: Vec<[f64; 3]> = self
                .read(position, 3)?
                .chunks_exact(3)
                .map(|p| place(transform(world, [p[0], p[1], p[2]]), placement))
                .collect();
            let indices = match primitive.indices {
                Some(accessor) => self.indices(accessor, positions.len())?,
                None => (0..u32::try_from(positions.len())?).collect(),
            };
            for [a, b, c] in triangles(&indices, mode) {
                let corners = if mirrored { [b, a, c] } else { [a, b, c] };
                let mut rings = Rings::default();
                rings.push(corners.map(|i| positions[i as usize]), false, false);
                if let Some(polygon) = rings.finish(part) {
                    polygons.push(OwnedPolygon {
                        owner: 0,
                        lod: Lod::new(2, 0),
                        polygon,
                    });
                }
            }
        }
        if polygons.is_empty() {
            return Ok(None);
        }
        let attributes = match &node.extras {
            Some(Value::Object(extras)) => extras.clone(),
            _ => serde_json::Map::new(),
        };
        Ok(Some(SourceObject {
            id: node.name.clone().or_else(|| mesh_def.name.clone()),
            polygons,
            installations: HashSet::new(),
            terrain_points: Vec::new(),
            attributes,
        }))
    }

    /// The vertex indices of accessor `index`, each checked against `vertices`.
    fn indices(&self, index: usize, vertices: usize) -> AnyResult<Vec<u32>> {
        let kind = self.accessor(index)?.component_type;
        ensure!(
            matches!(kind, 5121 | 5123 | 5125),
            "index accessor {index} has component type {kind}, not an unsigned integer"
        );
        let indices: Vec<u32> = self
            .read(index, 1)?
            .into_iter()
            .map(|v| {
                #[expect(
                    clippy::cast_possible_truncation,
                    clippy::cast_sign_loss,
                    reason = "an unsigned index of at most 32 bits"
                )]
                let v = v as u32;
                v
            })
            .collect();
        if let Some(&bad) = indices.iter().find(|&&i| i as usize >= vertices) {
            bail!("index accessor {index} names vertex {bad}, but the primitive has {vertices}");
        }
        Ok(indices)
    }

    fn accessor(&self, index: usize) -> AnyResult<&Accessor> {
        self.gltf
            .accessors
            .get(index)
            .with_context(|| format!("the glTF names accessor {index}, which it lacks"))
    }

    /// The values of accessor `index`, `width` per element, normalized integers scaled to `0..=1` or `-1..=1`.
    fn read(&self, index: usize, width: usize) -> AnyResult<Vec<f64>> {
        let accessor = self.accessor(index)?;
        ensure!(
            accessor.sparse.is_none(),
            "accessor {index} is sparse, which convert does not read"
        );
        let components = match accessor.kind.as_str() {
            "SCALAR" => 1,
            "VEC2" => 2,
            "VEC3" => 3,
            "VEC4" => 4,
            other => bail!("accessor {index} is a {other}, not a scalar or vector"),
        };
        ensure!(
            components == width,
            "accessor {index} has {components} components, but convert needs {width}"
        );
        let size = match accessor.component_type {
            5120 | 5121 => 1,
            5122 | 5123 => 2,
            5125 | 5126 => 4,
            other => bail!("accessor {index} has the unknown component type {other}"),
        };
        let Some(view_index) = accessor.buffer_view else {
            return Ok(vec![0.0; accessor.count * width]);
        };
        let view =
            self.gltf.buffer_views.get(view_index).with_context(|| {
                format!("the glTF names buffer view {view_index}, which it lacks")
            })?;
        let data = self
            .buffers
            .get(view.buffer)
            .and_then(|b| b.get(view.byte_offset..view.byte_offset + view.byte_length))
            .with_context(|| format!("buffer view {view_index} runs past its buffer"))?;
        let stride = view.byte_stride.unwrap_or(width * size);
        let mut values = Vec::with_capacity(accessor.count * width);
        for element in 0..accessor.count {
            for component in 0..width {
                let at = accessor.byte_offset + element * stride + component * size;
                let bytes = data
                    .get(at..at + size)
                    .with_context(|| format!("accessor {index} runs past its buffer view"))?;
                values.push(component_value(
                    accessor.component_type,
                    accessor.normalized,
                    bytes,
                ));
            }
        }
        Ok(values)
    }
}

impl Node {
    /// The node's transform relative to its parent: its `matrix`, or else its translation, rotation and scale.
    fn local(&self) -> Matrix {
        if let Some(matrix) = self.matrix {
            return matrix;
        }
        let [tx, ty, tz] = self.translation.unwrap_or([0.0; 3]);
        let [x, y, z, w] = self.rotation.unwrap_or([0.0, 0.0, 0.0, 1.0]);
        let [sx, sy, sz] = self.scale.unwrap_or([1.0; 3]);
        [
            (1.0 - 2.0 * (y * y + z * z)) * sx,
            2.0 * (x * y + z * w) * sx,
            2.0 * (x * z - y * w) * sx,
            0.0,
            2.0 * (x * y - z * w) * sy,
            (1.0 - 2.0 * (x * x + z * z)) * sy,
            2.0 * (y * z + x * w) * sy,
            0.0,
            2.0 * (x * z + y * w) * sz,
            2.0 * (y * z - x * w) * sz,
            (1.0 - 2.0 * (x * x + y * y)) * sz,
            0.0,
            tx,
            ty,
            tz,
            1.0,
        ]
    }
}

/// The part a material name stands for: a `CityGML` surface type such as `RoofSurface`, or a name holding `roof`, `wall`, `ground`, `window` or `door`.
fn semantic_of_material(name: &str) -> Option<Semantic> {
    if let Some(semantic) = Semantic::of(name) {
        return Some(semantic);
    }
    let lower = name.to_ascii_lowercase();
    [
        ("roof", Part::Roof),
        ("wall", Part::Wall),
        ("ground", Part::Ground),
        ("window", Part::Window),
        ("door", Part::Door),
    ]
    .into_iter()
    .find(|(word, _)| lower.contains(word))
    .map(|(_, part)| Semantic::Seen(part))
}

/// The triangles of a primitive of `mode` with `indices`.
fn triangles(indices: &[u32], mode: u32) -> Vec<[u32; 3]> {
    match mode {
        TRIANGLE_STRIP => indices
            .windows(3)
            .enumerate()
            .map(|(i, w)| {
                if i % 2 == 0 {
                    [w[0], w[1], w[2]]
                } else {
                    [w[1], w[0], w[2]]
                }
            })
            .collect(),
        TRIANGLE_FAN => indices
            .get(1..)
            .unwrap_or_default()
            .windows(2)
            .map(|w| [indices[0], w[0], w[1]])
            .collect(),
        _ => indices
            .chunks_exact(3)
            .map(|t| [t[0], t[1], t[2]])
            .collect(),
    }
}

fn component_value(kind: u32, normalized: bool, b: &[u8]) -> f64 {
    match kind {
        5120 => {
            let v = f64::from(i8::from_le_bytes([b[0]]));
            if normalized { (v / 127.0).max(-1.0) } else { v }
        }
        5121 => {
            let v = f64::from(b[0]);
            if normalized { v / 255.0 } else { v }
        }
        5122 => {
            let v = f64::from(i16::from_le_bytes([b[0], b[1]]));
            if normalized {
                (v / 32767.0).max(-1.0)
            } else {
                v
            }
        }
        5123 => {
            let v = f64::from(u16::from_le_bytes([b[0], b[1]]));
            if normalized { v / 65535.0 } else { v }
        }
        5125 => f64::from(u32::from_le_bytes([b[0], b[1], b[2], b[3]])),
        _ => f64::from(f32::from_le_bytes([b[0], b[1], b[2], b[3]])),
    }
}

fn multiply(a: &Matrix, b: &Matrix) -> Matrix {
    let mut out = [0.0; 16];
    for column in 0..4 {
        for row in 0..4 {
            out[column * 4 + row] = (0..4).map(|k| a[k * 4 + row] * b[column * 4 + k]).sum();
        }
    }
    out
}

fn transform(m: &Matrix, [x, y, z]: [f64; 3]) -> [f64; 3] {
    [
        m[0] * x + m[4] * y + m[8] * z + m[12],
        m[1] * x + m[5] * y + m[9] * z + m[13],
        m[2] * x + m[6] * y + m[10] * z + m[14],
    ]
}

/// The determinant of the linear part of `m`, negative if it mirrors.
fn determinant(m: &Matrix) -> f64 {
    m[0] * (m[5] * m[10] - m[9] * m[6]) - m[4] * (m[1] * m[10] - m[9] * m[2])
        + m[8] * (m[1] * m[6] - m[5] * m[2])
}

/// A glTF position in the input CRS: `+Y` up turned `+Z` up, then moved by the origin.
fn place([x, y, z]: [f64; 3], placement: &Placement) -> [f64; 3] {
    let [x, y, z] = if placement.z_up {
        [x, y, z]
    } else {
        [x, -z, y]
    };
    let [ox, oy, oz] = placement.origin;
    [x + ox, y + oy, z + oz]
}

fn decode_base64(text: &str) -> AnyResult<Vec<u8>> {
    let mut out = Vec::with_capacity(text.len() / 4 * 3);
    let (mut bits, mut count) = (0_u32, 0);
    for c in text.bytes() {
        let value = match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'+' | b'-' => 62,
            b'/' | b'_' => 63,
            b'=' | b'\r' | b'\n' | b' ' => continue,
            _ => bail!("{:?} is not a base64 character", char::from(c)),
        };
        bits = ((bits << 6) | u32::from(value)) & 0xFFFF;
        count += 6;
        if count >= 8 {
            count -= 8;
            out.push((bits >> count).to_le_bytes()[0]);
        }
    }
    Ok(out)
}

/// A relative URI with its `%XX` escapes decoded.
fn percent_decode(uri: &str) -> String {
    let bytes = uri.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && let Some(byte) = uri
                .get(i + 1..i + 3)
                .and_then(|h| u8::from_str_radix(h, 16).ok())
        {
            out.push(byte);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn y_up_turns_into_z_up_and_moves_by_the_origin() {
        let placement = Placement {
            origin: [100.0, 200.0, 5.0],
            z_up: false,
        };
        assert_eq!(place([1.0, 2.0, 3.0], &placement), [101.0, 197.0, 7.0]);
        let z_up = Placement {
            z_up: true,
            ..placement
        };
        assert_eq!(place([1.0, 2.0, 3.0], &z_up), [101.0, 202.0, 8.0]);
    }

    #[test]
    fn trs_composes_scale_then_rotation_then_translation() {
        let half = std::f64::consts::FRAC_1_SQRT_2;
        let node = Node {
            name: None,
            mesh: None,
            children: Vec::new(),
            matrix: None,
            translation: Some([10.0, 0.0, 0.0]),
            rotation: Some([0.0, 0.0, half, half]),
            scale: Some([2.0, 2.0, 2.0]),
            extras: None,
        };
        let [x, y, z] = transform(&node.local(), [1.0, 0.0, 0.0]);
        assert!((x - 10.0).abs() < 1e-12 && (y - 2.0).abs() < 1e-12 && z.abs() < 1e-12);
        assert!(determinant(&node.local()) > 0.0);
    }

    #[test]
    fn strips_and_fans_keep_a_consistent_winding() {
        assert_eq!(
            triangles(&[0, 1, 2, 3], TRIANGLE_STRIP),
            [[0, 1, 2], [2, 1, 3]]
        );
        assert_eq!(
            triangles(&[0, 1, 2, 3], TRIANGLE_FAN),
            [[0, 1, 2], [0, 2, 3]]
        );
        assert_eq!(triangles(&[0, 1, 2, 3, 4], TRIANGLES), [[0, 1, 2]]);
    }

    #[test]
    fn material_names_pick_parts() {
        assert_eq!(
            semantic_of_material("RoofSurface"),
            Some(Semantic::Seen(Part::Roof))
        );
        assert_eq!(
            semantic_of_material("ClosureSurface"),
            Some(Semantic::Hidden)
        );
        assert_eq!(
            semantic_of_material("Brick_Wall_01"),
            Some(Semantic::Seen(Part::Wall))
        );
        assert_eq!(semantic_of_material("Material.001"), None);
    }

    #[test]
    fn base64_and_percent_escapes_decode() {
        assert_eq!(decode_base64("AAECAw==").unwrap(), [0, 1, 2, 3]);
        assert_eq!(percent_decode("my%20model.bin"), "my model.bin");
    }
}
