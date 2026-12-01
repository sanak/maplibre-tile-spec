//! End-to-end tests of `mlt convert` tiling glTF `.glb` and `.gltf` files into directories of v2 `Meshes` tiles.

#![cfg(not(feature = "hotpath"))]

mod city;

use std::fs;
use std::path::PathBuf;

use serde_json::{Value, json};

use self::city::*;

/// The corners of a 10 m by 10 m box 15 m tall, `+Z` up, corner `i + 2j + 4k` at `(10i, 10j, 15k)`.
fn box_corners() -> Vec<[f32; 3]> {
    (0..8)
        .map(|c| {
            let bit = |b: u32| if c & (1 << b) == 0 { 0.0 } else { 1.0 };
            [10.0 * bit(0), 10.0 * bit(1), 15.0 * bit(2)]
        })
        .collect()
}

/// The box's twelve triangles, counter-clockwise seen from outside.
const BOX_TRIANGLES: [u16; 36] = [
    0, 2, 3, 0, 3, 1, // ground
    4, 5, 7, 4, 7, 6, // roof
    0, 1, 5, 0, 5, 4, // south wall
    2, 6, 7, 2, 7, 3, // north wall
    0, 4, 6, 0, 6, 2, // west wall
    1, 3, 7, 1, 7, 5, // east wall
];

/// The positions and indices of `corners` and [`BOX_TRIANGLES`] in one buffer.
fn buffer(corners: &[[f32; 3]]) -> Vec<u8> {
    let mut bytes: Vec<u8> = corners
        .iter()
        .flatten()
        .flat_map(|v| v.to_le_bytes())
        .collect();
    bytes.extend(BOX_TRIANGLES.iter().flat_map(|i| i.to_le_bytes()));
    bytes
}

/// A glTF document drawing the box once, from a node named `tower` with `node` merged into it, its buffer at `uri` if given.
fn document(byte_length: usize, uri: Option<String>, node: &Value) -> Value {
    let mut tower = json!({ "name": "tower", "mesh": 0, "extras": { "height": 15 } });
    tower
        .as_object_mut()
        .unwrap()
        .extend(node.as_object().unwrap().clone());
    let mut buffer = json!({ "byteLength": byte_length });
    if let Some(uri) = uri {
        buffer["uri"] = json!(uri);
    }
    json!({
        "asset": { "version": "2.0" },
        "scene": 0,
        "scenes": [{ "nodes": [0] }],
        "nodes": [tower],
        "meshes": [{ "primitives": [{ "attributes": { "POSITION": 0 }, "indices": 1 }] }],
        "accessors": [
            { "bufferView": 0, "componentType": 5126, "count": 8, "type": "VEC3" },
            { "bufferView": 1, "componentType": 5123, "count": 36, "type": "SCALAR" },
        ],
        "bufferViews": [
            { "buffer": 0, "byteOffset": 0, "byteLength": 96 },
            { "buffer": 0, "byteOffset": 96, "byteLength": 72 },
        ],
        "buffers": [buffer],
    })
}

/// `json` and `bin` as a GLB file, each chunk padded to four bytes.
fn glb(json: &Value, bin: &[u8]) -> Vec<u8> {
    let mut json = json.to_string().into_bytes();
    json.resize(json.len().next_multiple_of(4), b' ');
    let mut bin = bin.to_vec();
    bin.resize(bin.len().next_multiple_of(4), 0);
    let total = 12 + 8 + json.len() + 8 + bin.len();
    let mut out = Vec::with_capacity(total);
    out.extend(b"glTF");
    out.extend(2_u32.to_le_bytes());
    out.extend(u32::try_from(total).unwrap().to_le_bytes());
    for (kind, chunk) in [(0x4E4F_534A_u32, &json), (0x004E_4942, &bin)] {
        out.extend(u32::try_from(chunk.len()).unwrap().to_le_bytes());
        out.extend(kind.to_le_bytes());
        out.extend(chunk.iter());
    }
    out
}

fn base64(bytes: &[u8]) -> String {
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::new();
    for chunk in bytes.chunks(3) {
        let b = [0, 1, 2].map(|i| u32::from(chunk.get(i).copied().unwrap_or(0)));
        let n = (b[0] << 16) | (b[1] << 8) | b[2];
        for i in 0..4 {
            if i <= chunk.len() {
                out.push(char::from(ALPHABET[((n >> (18 - 6 * i)) & 63) as usize]));
            } else {
                out.push('=');
            }
        }
    }
    out
}

/// The box as a `+Y` up GLB file with its origin at `(0, 0, 0)`.
fn y_up_glb(dir: &TempDir) -> PathBuf {
    let corners: Vec<[f32; 3]> = box_corners().iter().map(|&[x, y, z]| [x, z, -y]).collect();
    let bin = buffer(&corners);
    let path = dir.0.join("tower.glb");
    fs::write(&path, glb(&document(bin.len(), None, &json!({})), &bin)).unwrap();
    path
}

#[test]
fn a_y_up_glb_and_a_z_up_gltf_of_one_box_tile_alike_into_a_closed_outward_mesh() {
    let dir = TempDir::new();
    let from_glb = dir.0.join("glb");
    let origin = format!("{E},{N},0");
    convert(
        &y_up_glb(&dir),
        &from_glb,
        &[
            "--mlt-version",
            "2",
            "--max-zoom",
            "16",
            "--min-zoom",
            "15",
            "--crs",
            "EPSG:25832",
            "--origin",
            &origin,
            "--verify",
        ],
    );
    let z16 = tiles(&from_glb, 16);
    for expected in [
        "gml_id=tower",
        " height=",
        "z=0..1500",
        "wall=8 roof=2 ground=2",
        "closed",
        "outward",
    ] {
        assert!(z16.contains(expected), "expected {expected:?} in:\n{z16}");
    }

    let bin = buffer(&box_corners());
    let uri = format!("data:application/octet-stream;base64,{}", base64(&bin));
    let node = json!({ "translation": [E, N, 0.0] });
    let gltf = dir.write(
        "tower.gltf",
        &document(bin.len(), Some(uri), &node).to_string(),
    );
    let from_gltf = dir.0.join("gltf");
    convert(
        &gltf,
        &from_gltf,
        &[
            "--mlt-version",
            "2",
            "--max-zoom",
            "16",
            "--min-zoom",
            "15",
            "--crs",
            "25832",
            "--up-axis",
            "z",
            "--verify",
        ],
    );
    for zoom in 15..=16 {
        assert_eq!(
            tiles(&from_gltf, zoom),
            tiles(&from_glb, zoom),
            "zoom {zoom}"
        );
    }
}

#[test]
fn a_gltf_input_needs_a_crs() {
    let dir = TempDir::new();
    let out = mlt_convert(
        &y_up_glb(&dir),
        &dir.0.join("out"),
        &["--mlt-version", "2", "--max-zoom", "16"],
    );
    assert!(!out.status.success());
    let stderr = stderr_of(&dir, &out);
    assert!(
        stderr.contains("a glTF file names no CRS, so it needs --crs, such as --crs EPSG:25832"),
        "{stderr}"
    );
}

#[test]
fn gltf_placement_flags_are_rejected_for_other_inputs() {
    let dir = TempDir::new();
    let input = dir.write(
        "in.gml",
        &city_model(
            "EPSG:25832",
            &[building(
                "house",
                &[cuboid(2, [E, N, 0.0], [E + 10.0, N + 10.0, 5.0])],
            )],
        ),
    );
    let out = mlt_convert(
        &input,
        &dir.0.join("out"),
        &[
            "--mlt-version",
            "2",
            "--max-zoom",
            "16",
            "--origin",
            "1,2,3",
        ],
    );
    assert!(!out.status.success());
    assert_eq!(
        stderr_of(&dir, &out).trim_end(),
        "Error: --origin places a glTF input, but the input is neither a .glb or .gltf file nor a directory of them: [TMP]/in.gml"
    );
}
