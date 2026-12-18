// The queue's jobs: a piece downloaded (search unpacked beside it), an area of the height map saved, a piece's files
// moved to another folder.
use super::fetch::{GetOpts, Got, get_url, room_for};
use super::moving::move_tree;
use super::photon::{stop_photon, tar};
use super::plan::mb;
use super::search::run_photon;
use super::sources::{about, file_of, newest};
use super::state::{dir_of, k, same_path, save, set_job};
use super::terrain_areas::{AreaOpts, AreaProgress, save_area};
use crate::base::*;
use crate::shared::maps::*;
use std::path::Path;

fn job(j: MapJob) {
    set_job(Some(j));
}

pub async fn get_piece(piece: MapPiece, folder: &str, signal: &Signal) -> Res {
    job(MapJob { piece: Some(piece), phase: MapPhase::Looking, ..MapJob::default() });
    let dest = files::text(Path::new(folder).join(file_of(piece)));
    let part = format!("{dest}.part");
    let begun =
        if Path::new(&part).exists() { k(|k| k.parts.get(&piece).cloned()).unwrap_or_default() } else { String::new() };
    let src = newest(piece, &begun).await?;
    let there = if piece == MapPiece::Search {
        Path::new(folder).join("search").join("photon_data").exists()
    } else {
        Path::new(&dest).exists()
    };
    if k(|k| k.have.get(&piece).is_some_and(|h| h.version == src.version)) && there {
        return Ok(());
    }
    // (A partial file of an older version can't be added to.)
    if k(|k| k.parts.get(&piece).is_some_and(|v| !v.is_empty() && *v != src.version)) {
        let _ = std::fs::remove_file(&part);
    }
    k(|k| k.parts.insert(piece, src.version.clone()));
    save()?;
    let partial = std::fs::metadata(&part).map_or(0, |m| m.len()) as f64;
    // Room for it (and for search, for it unpacked beside it), with 10 GB to spare.
    let size = src.size.filter(|n| *n != 0).unwrap_or_else(|| about(piece)) as f64;
    let need = size - partial + if piece == MapPiece::Search { size * 1.6 } else { 0.0 };
    room_for(folder, need)?;
    let has_md5 = src.md5.is_some();
    let tell = move |g: Got| {
        let checking = g.rate == 0.0 && g.done >= g.total && has_md5;
        job(MapJob {
            piece: Some(piece),
            phase: if checking { MapPhase::Checking } else { MapPhase::Downloading },
            done: g.done,
            total: if g.total != 0 { g.total } else { size as i64 },
            rate: g.rate,
            ..MapJob::default()
        });
    };
    let o = GetOpts {
        signal,
        limit: &mb,
        tell: &tell,
        size: src.size.filter(|n| *n != 0),
        md5: src.md5.clone(),
        sha256: None,
    };
    get_url(&src.url, &dest, o).await?;
    let mut bytes = std::fs::metadata(&dest)?.len() as i64;
    if piece == MapPiece::Search {
        bytes = unpack_search(folder, &dest, signal).await?;
    }
    k(|k| {
        k.have.insert(piece, MapHave { version: src.version.clone(), bytes, at: js::now() });
        k.parts.shift_remove(&piece);
    });
    save()
}

/// Photon's database, unpacked beside its archive (Windows' own tar reads bzip2); the old one goes once the new is in.
async fn unpack_search(folder: &str, archive: &str, signal: &Signal) -> Res<i64> {
    let dir = Path::new(folder).join("search");
    let into = dir.join("new");
    job(MapJob { piece: Some(MapPiece::Search), phase: MapPhase::Unpacking, ..MapJob::default() });
    let _ = std::fs::remove_dir_all(&into);
    std::fs::create_dir_all(&into)?;
    // (The drive filling up while it unpacks stops it.)
    let (stop, full) = (signal.child(), Rc::new(std::cell::RefCell::new(String::new())));
    let (s2, f2, fo) = (stop.clone(), full.clone(), folder.to_string());
    let room = every(2000, move || {
        if let Err(e) = room_for(&fo, 0.0) {
            *f2.borrow_mut() = e.message;
            s2.abort("full");
        }
    });
    let o = proc::Opts { signal: Some(stop), ..Default::default() };
    let r = proc::run(tar(), &["-xjf", archive, "-C", &files::text(&into)], o).await;
    room.stop();
    let r = r?;
    if !r.ok() {
        let full = full.borrow().clone();
        if !full.is_empty() {
            bail!("{full}");
        }
        if signal.aborted() {
            bail!("Cancelled");
        }
        let err = r.err();
        let err = js::from(err.trim(), -300);
        let code = r.code.map_or_else(|| "null".into(), |c| c.to_string());
        let why = if err.is_empty() { format!("tar ended with {code}") } else { err.to_string() };
        bail!("Unpacking the search database failed: {why}");
    }
    let (got, to) = (into.join("photon_data"), dir.join("photon_data"));
    if !got.exists() {
        bail!("The search database's archive didn't hold a photon_data folder.");
    }
    let _ = std::fs::remove_dir_all(&to);
    std::fs::rename(&got, &to)?;
    let _ = std::fs::remove_dir_all(&into);
    let _ = std::fs::remove_file(archive);
    let to2 = to.clone();
    heavy(move || size_of_dir(&to2)).await?
}
fn size_of_dir(dir: &Path) -> Res<i64> {
    let mut n = 0;
    for d in std::fs::read_dir(dir)? {
        let d = d?;
        n += if d.file_type()?.is_dir() { size_of_dir(&d.path())? } else { std::fs::metadata(d.path())?.len() as i64 };
    }
    Ok(n)
}

pub async fn get_area(id: &str, folder: &str, signal: &Signal) -> Res {
    let Some(a) = k(|k| k.areas.iter().find(|x| x.id == id).cloned()) else { return Ok(()) };
    job(MapJob { area: Some(id.into()), phase: MapPhase::Looking, ..MapJob::default() });
    let id2 = id.to_string();
    let tell = move |p: AreaProgress| {
        job(MapJob {
            area: Some(id2.clone()),
            phase: p.phase,
            done: p.done,
            total: p.total,
            rate: p.rate,
            ..MapJob::default()
        });
        k(|k| {
            if let Some(a) = k.areas.iter_mut().find(|x| x.id == id2) {
                (a.tiles, a.bytes, a.left) = (p.tiles, p.bytes, p.left);
            }
        });
    };
    let zoom = a.max_zoom.clamp(0, 18) as u32;
    let (tiles, bytes) = save_area(folder, &a.bounds, zoom, AreaOpts { signal, limit: &mb, tell: &tell }).await?;
    k(|k| {
        if let Some(a) = k.areas.iter_mut().find(|x| x.id == id) {
            (a.tiles, a.bytes, a.left, a.at) = (tiles, bytes, 0, js::now());
        }
    });
    save()
}

/// A piece's files to another folder (to: None, the main one); the piece reads from there once they're all in.
pub async fn do_move(place: MapPlace, to: Option<String>, signal: &Signal) -> Res {
    let from = dir_of(place);
    let dest = to.clone().or_else(|| k(|k| k.folder.clone()));
    job(MapJob { moving: Some(place), phase: MapPhase::Moving, ..MapJob::default() });
    // (JavaScript's await lets the request that queued it answer first, with this job in it, even when the move is
    // only a rename.)
    tokio::task::yield_now().await;
    let Some(dest) = dest.filter(|d| !d.is_empty()) else { bail!("Choose a folder for map data first.") };
    let was_on = place == MapPlace::Search && k(|k| k.photon.on);
    if let Some(from) = from.as_deref().filter(|f| !same_path(Some(f), Some(&dest))) {
        if place == MapPlace::Search {
            stop_photon().await;
        }
        let tell = |g: Got| {
            job(MapJob {
                moving: Some(place),
                phase: MapPhase::Moving,
                done: g.done,
                total: g.total,
                rate: g.rate,
                ..MapJob::default()
            });
        };
        let (a, b) = (Path::new(from).join(place.as_str()), Path::new(&dest).join(place.as_str()));
        move_tree(&files::text(a), &files::text(b), signal, &tell).await?;
    }
    k(|k| match &to {
        Some(t) => _ = k.folders.insert(place, Some(t.clone())),
        None => _ = k.folders.shift_remove(&place),
    });
    save()?;
    // (Search runs from the new folder; a portable Java went along, so it's looked for there.)
    if place == MapPlace::Search {
        k(|k| k.photon.java = None);
        if was_on {
            go(run_photon());
        }
    }
    Ok(())
}
