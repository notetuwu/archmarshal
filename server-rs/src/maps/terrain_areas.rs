// Areas of the height map saved for offline: their tiles to a zoom, got from Mapterhorn's files in long ranges.
use super::fetch::{Speed, cancelled, pace, room_for};
use super::pmtiles::read_range;
use super::terrain_source::{archive, file_for, files, keep, none_path, tile_path};
use crate::base::*;
use crate::shared::maps::MapPhase;
use futures_util::future::join_all;
use indexmap::IndexMap;
use std::f64::consts::PI;
use std::path::PathBuf;

pub struct Range {
    pub x0: i64,
    pub x1: i64,
    pub y0: i64,
    pub y1: i64,
}
/// The tiles of zoom z over the bounds [west, south, east, north].
pub fn tile_range(b: &[f64; 4], z: u32) -> Range {
    let n = 2f64.powi(z as i32);
    let clamp_lat = |v: f64| v.clamp(-85.0511, 85.0511);
    let tx = |lon: f64| ((lon + 180.0) / 360.0 * n).floor().max(0.0).min(n - 1.0) as i64;
    let ty = |lat: f64| {
        let r = clamp_lat(lat) * PI / 180.0;
        ((1.0 - (r.tan() + 1.0 / r.cos()).ln() / PI) / 2.0 * n).floor().max(0.0).min(n - 1.0) as i64
    };
    Range { x0: tx(b[0]), x1: tx(b[2]), y0: ty(b[3]), y1: ty(b[1]) }
}

/// How many tiles an area has up to a zoom (before asking which of them Mapterhorn has).
pub fn count_tiles(b: &[f64; 4], max_zoom: u32) -> f64 {
    (0..=max_zoom).map(|z| tile_range(b, z)).map(|r| ((r.x1 - r.x0 + 1) * (r.y1 - r.y0 + 1)) as f64).sum()
}
/// At most this many tiles in one area (a large country to zoom 16 is about this).
pub const AREA_LIMIT: f64 = 5_000_000.0;

#[derive(Clone, Copy, Debug)]
pub struct AreaProgress {
    pub phase: MapPhase,
    pub done: i64,
    pub total: i64,
    pub rate: f64,
    pub tiles: i64,
    pub bytes: i64,
    pub left: i64,
}
pub struct AreaOpts<'a> {
    pub signal: &'a Signal,
    pub limit: &'a dyn Fn() -> f64,
    pub tell: &'a dyn Fn(AreaProgress),
}

/// Gets the tiles of an area that aren't kept yet. Each file's tiles are got in long ranges (tiles next to each other
/// on the map are next to each other in the file), at the speed limit. Answers how many tiles and bytes the area has
/// in all.
pub async fn save_area(folder: &str, b: &[f64; 4], max_zoom: u32, o: AreaOpts<'_>) -> Res<(i64, i64)> {
    let l = files(folder).await?;
    // Looking: which tiles are wanted and where each one is.
    let mut want: IndexMap<String, Vec<(PathBuf, u64, u64)>> = IndexMap::new();
    let (mut tiles, mut bytes, mut missing, mut looked) = (0i64, 0i64, 0i64, 0i64);
    let all = count_tiles(b, max_zoom) as i64;
    let mut nothing: Vec<PathBuf> = vec![];
    for z in 0..=max_zoom {
        let r = tile_range(b, z);
        let mut jobs = vec![];
        for x in r.x0..=r.x1 {
            for y in r.y0..=r.y1 {
                let file = tile_path(folder, z, x, y);
                looked += 1;
                if looked % 2000 == 0 {
                    tokio::task::yield_now().await;
                }
                if file.exists() {
                    tiles += 1;
                    bytes += std::fs::metadata(&file).map_or(0, |m| m.len() as i64);
                    continue;
                }
                if none_path(&file).exists() {
                    continue;
                }
                let Some(it) = file_for(&l, z, x, y) else { continue }; // (The list itself says so.)
                jobs.push(async move { (archive(&it.url).locate(z, x, y).await, it.url.clone(), file) });
                if jobs.len() >= 64 {
                    for (at, url, file) in join_all(jobs.drain(..)).await {
                        note(at?, url, file, &mut want, &mut nothing, &mut missing, &mut tiles, &mut bytes);
                    }
                    let p = AreaProgress {
                        phase: MapPhase::Looking,
                        done: looked,
                        total: all,
                        rate: 0.0,
                        tiles,
                        bytes,
                        left: missing,
                    };
                    (o.tell)(p);
                }
                if o.signal.aborted() {
                    return Err(cancelled());
                }
            }
        }
        for (at, url, file) in join_all(jobs).await {
            note(at?, url, file, &mut want, &mut nothing, &mut missing, &mut tiles, &mut bytes);
        }
    }
    for (i, f) in nothing.iter().enumerate() {
        if i % 50 == 49 {
            tokio::task::yield_now().await;
        }
        if o.signal.aborted() {
            return Err(cancelled());
        }
        keep(f, None)?;
    }
    // Getting: per file, the tiles in the file's order, joined into ranges of up to 32 MB where the gaps are small.
    let total: u64 = want.values().flatten().map(|t| t.2).sum();
    room_for(folder, total as f64)?;
    let (mut done, mut left, mut speed) = (0i64, missing, Speed::default());
    for (url, list) in want.iter_mut() {
        list.sort_by_key(|t| t.1);
        let mut i = 0;
        while i < list.len() {
            let mut j = i + 1;
            while j < list.len()
                && (list[j].1 as i64 - (list[j - 1].1 + list[j - 1].2) as i64) < 262_144
                && list[j].1 + list[j].2 - list[i].1 < 33_554_432
            {
                j += 1;
            }
            let (from, to) = (list[i].1, list[j - 1].1 + list[j - 1].2);
            room_for(folder, (to - from) as f64)?;
            let got = read_range(url, from, to, Some(o.signal), false).await?;
            for t in &list[i..j] {
                let a = (t.1 - from) as usize;
                keep(&t.0, Some(&got[a..a + t.2 as usize]))?;
            }
            done += list[i..j].iter().map(|t| t.2 as i64).sum::<i64>();
            left -= (j - i) as i64;
            speed.add((to - from) as usize);
            pace((to - from) as f64, (o.limit)()).await;
            let p = AreaProgress {
                phase: MapPhase::Downloading,
                done,
                total: total as i64,
                rate: speed.rate(),
                tiles,
                bytes,
                left,
            };
            (o.tell)(p);
            if o.signal.aborted() {
                return Err(cancelled());
            }
            i = j;
        }
    }
    Ok((tiles, bytes))
}

#[allow(clippy::too_many_arguments)]
fn note(
    at: Option<(u64, u64)>,
    url: String,
    file: PathBuf,
    want: &mut IndexMap<String, Vec<(PathBuf, u64, u64)>>,
    nothing: &mut Vec<PathBuf>,
    missing: &mut i64,
    tiles: &mut i64,
    bytes: &mut i64,
) {
    let Some((offset, length)) = at else {
        nothing.push(file);
        return;
    };
    want.entry(url).or_default().push((file, offset, length));
    *missing += 1;
    *tiles += 1;
    *bytes += length as i64;
}
