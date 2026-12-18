// The height map, from Mapterhorn (https://mapterhorn.com): 9.9 TB in full, so it isn't downloaded whole. A tile the map
// asks for (GET /api/maps/terrain/z/x/y.webp) is answered from the map data folder when it's there, and otherwise read
// out of Mapterhorn's files by range (pmtiles.rs), kept, and answered. Kept tiles stay: what was looked at once works
// without the internet. An area can be saved ahead of time (terrain_areas.rs): its tiles to a zoom, got in long ranges.
//
// The tiles are Mapterhorn's own bytes (Terrarium-encoded WebP, 512 pixels), as tiles.mapterhorn.com serves them, so a
// map switches from that address to this one without any other change. Where Mapterhorn has no tile (past zoom 12
// outside the surveyed countries), the answer is 404, as there.
//
// On disk: terrain/tiles/z/x/y.webp, and an empty y.none where Mapterhorn has none. Mapterhorn's list of files
// (download_urls.json: the planet to zoom 12, and a file per surveyed region from zoom 13) is kept beside them, so the
// kept tiles are found by the same rules without the internet.
use super::fetch::room_for;
use super::pmtiles::read_range;
use super::terrain_source::{archive, file_for, files, keep, none_path, tile_path};
use crate::base::task::Shared;
use crate::base::*;
use std::cell::RefCell;
use std::collections::HashMap;
use std::path::PathBuf;

type Tile = Res<Option<Rc<Vec<u8>>>>;
thread_local! {
    static ASKED: RefCell<HashMap<PathBuf, Shared<Tile>>> = RefCell::default();
}

/// Tile z/x/y's bytes (None: Mapterhorn has none there). From the folder when kept; else got and kept.
pub async fn terrain_tile(folder: &str, z: u32, x: i64, y: i64) -> Tile {
    let file = tile_path(folder, z, x, y);
    if file.exists() {
        return Ok(Some(Rc::new(tokio::fs::read(&file).await?)));
    }
    if none_path(&file).exists() {
        return Ok(None);
    }
    let have = ASKED.with_borrow(|a| a.get(&file).cloned());
    let p = match have {
        Some(p) => p,
        None => {
            let (folder, f) = (folder.to_string(), file.clone());
            let p = task::shared(async move {
                let got = async {
                    let l = files(&folder).await?;
                    let Some(it) = file_for(&l, z, x, y) else { return Ok(None) };
                    let bytes = match archive(&it.url).locate(z, x, y).await? {
                        Some((o, n)) => {
                            Some(read_range(&it.url, o, o + n, Some(&Signal::timeout(60_000)), false).await?)
                        }
                        None => None,
                    };
                    // (The map gets its tile also when the drive is full or gone: it just isn't kept.)
                    let kept = room_for(&folder, bytes.as_ref().map_or(0, Vec::len) as f64)
                        .and_then(|_| keep(&f, bytes.as_deref()));
                    if let Err(e) = kept {
                        eprintln!("[maps] {}", e.message);
                    }
                    Ok(bytes.map(Rc::new))
                }
                .await;
                ASKED.with_borrow_mut(|a| a.remove(&f));
                got
            });
            ASKED.with_borrow_mut(|a| a.insert(file, p.clone()));
            p
        }
    };
    p.await
}
