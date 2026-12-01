//! Pack a `z/x/y.mlt` tile directory, such as `mlt convert` writes for a `CityGML` input, into
//! an uncompressed `.pmtiles` archive. Its zooms, bounds and `vector_layers` come from the tiles.
//!
//! `cargo run --release -p mlt --example dir_to_pmtiles -- <dir> <out.pmtiles>`

use std::collections::BTreeMap;
use std::f64::consts::PI;
use std::fs;
use std::path::{Path, PathBuf};

use anyhow::{Context as _, Result, bail};
use mlt_core::{Decoder, Parser, PropKind};
use pmtiles::{Compression, PmTilesWriter, TileCoord, TileId, TileType};
use serde_json::{Value, json};
use walkdir::WalkDir;

fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let [dir, out] = &args[..] else {
        bail!("usage: dir_to_pmtiles <dir> <out.pmtiles>");
    };
    let dir = Path::new(dir);
    if Path::new(out).exists() {
        bail!("{out} already exists");
    }

    let mut tiles: Vec<(u64, TileCoord, PathBuf)> = Vec::new();
    for entry in WalkDir::new(dir) {
        let entry = entry?;
        let path = entry.path();
        if path.extension().is_none_or(|e| e != "mlt") {
            continue;
        }
        let rel = path.strip_prefix(dir)?.with_extension("");
        let zxy: Option<Vec<u32>> = rel
            .iter()
            .map(|c| c.to_str().and_then(|s| s.parse().ok()))
            .collect();
        let Some([z, x, y]) = zxy.as_deref().and_then(|v| <[u32; 3]>::try_from(v).ok()) else {
            bail!("{} is not z/x/y.mlt", rel.display());
        };
        let coord = TileCoord::new(u8::try_from(z)?, x, y)?;
        tiles.push((TileId::from(coord).value(), coord, path.to_owned()));
    }
    if tiles.is_empty() {
        bail!("no .mlt tiles under {}", dir.display());
    }
    // Tiles added in id order keep the archive clustered.
    tiles.sort_unstable_by_key(|t| t.0);

    let min_zoom = tiles.iter().map(|t| t.1.z()).min().unwrap_or(0);
    let max_zoom = tiles.iter().map(|t| t.1.z()).max().unwrap_or(0);
    let deepest = tiles.iter().filter(|t| t.1.z() == max_zoom);
    let (mut west, mut south, mut east, mut north) = (180.0_f64, 90.0_f64, -180.0_f64, -90.0_f64);
    for (_, c, _) in deepest {
        let [w, n] = lon_lat(c.z(), c.x(), c.y());
        let [e, s] = lon_lat(c.z(), c.x() + 1, c.y() + 1);
        (west, south, east, north) = (west.min(w), south.min(s), east.max(e), north.max(n));
    }
    let center = [f64::midpoint(west, east), f64::midpoint(south, north)];

    // Each layer's fields, gathered over every tile.
    let mut layers: BTreeMap<String, BTreeMap<String, &'static str>> = BTreeMap::new();
    for (_, _, path) in &tiles {
        let bytes = fs::read(path).with_context(|| format!("reading {}", path.display()))?;
        for layer in Parser::with_max_size(1 << 30).parse_layers(&bytes)? {
            let Some(layer) = layer.into_tile(&mut Decoder::with_max_size(1 << 30))? else {
                continue;
            };
            let fields = layers.entry(layer.name().to_owned()).or_default();
            for (name, kind) in layer.property_names().iter().zip(layer.property_kinds()) {
                fields.insert(name.clone(), field_type(*kind));
            }
        }
    }
    let vector_layers: Vec<Value> = layers
        .into_iter()
        .map(|(id, fields)| json!({ "id": id, "minzoom": min_zoom, "maxzoom": max_zoom, "fields": fields }))
        .collect();
    let metadata = json!({
        "tilejson": "3.0.0",
        "format": "mlt",
        "minzoom": min_zoom,
        "maxzoom": max_zoom,
        "bounds": [west, south, east, north],
        "center": [center[0], center[1], min_zoom],
        "vector_layers": vector_layers,
    });

    let mut writer = PmTilesWriter::new(TileType::Mlt)
        .tile_compression(Compression::None)
        .min_zoom(min_zoom)
        .max_zoom(max_zoom)
        .bounds(west, south, east, north)
        .center_zoom(min_zoom)
        .center(center[0], center[1])
        .metadata(metadata.to_string())
        .create(fs::File::create(out)?)?;
    for (_, coord, path) in &tiles {
        writer.add_tile(*coord, &fs::read(path)?)?;
    }
    writer.finalize()?;
    eprintln!(
        "{} -> {out}: {} tiles at zooms {min_zoom}..={max_zoom}",
        dir.display(),
        tiles.len()
    );
    Ok(())
}

/// The north-west corner of tile `x`, `y` of `zoom`, as `[lon, lat]` in degrees.
fn lon_lat(zoom: u8, x: u32, y: u32) -> [f64; 2] {
    let n = f64::from(1_u32 << zoom);
    let lon = f64::from(x) / n * 360.0 - 180.0;
    let lat = (PI * (1.0 - 2.0 * f64::from(y) / n))
        .sinh()
        .atan()
        .to_degrees();
    [lon, lat]
}

fn field_type(kind: PropKind) -> &'static str {
    match kind {
        PropKind::Str => "String",
        PropKind::Bool => "Boolean",
        PropKind::I8
        | PropKind::U8
        | PropKind::I32
        | PropKind::U32
        | PropKind::I64
        | PropKind::U64
        | PropKind::F32
        | PropKind::F64 => "Number",
    }
}
