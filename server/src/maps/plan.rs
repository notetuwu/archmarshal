// The queue's rules: what a folder change forgets, what goes ahead of the downloads, what's busy, and the night hours.
use super::photon::stop_photon;
use super::state::{Count, ME, Queued, has_data, k, piece_of, stop_job};
use crate::base::*;
use crate::shared::maps::*;
use chrono::{Local, TimeZone, Timelike};

/// A piece now reads from another folder, its files not moved along: what was there counts no longer (downloaded again
/// there, or the height map's areas got again), unless that folder has it already.
pub fn forget(place: MapPlace, now: Option<&str>) {
    if place == MapPlace::Search {
        k(|k| {
            k.photon.on = false;
            k.photon.java = None;
        });
        go(stop_photon());
    }
    if has_data(place, now) {
        return;
    }
    k(|k| {
        if place == MapPlace::Terrain {
            k.kept = Count::default();
            for a in k.areas.iter_mut() {
                if a.tiles != 0 {
                    a.left = a.tiles;
                }
                a.tiles = 0;
                a.bytes = 0;
                let q = Queued::Area(a.id.clone());
                if !k.queue.iter().any(|x| x.same(&q)) {
                    k.queue.push(q);
                }
            }
        } else if let Some(p) = piece_of(place) {
            k.have.shift_remove(&p);
            k.parts.shift_remove(&p);
        }
    });
}
/// Puts a move or setting up search ahead of the downloads, and stops a download under way for it (it goes on later;
/// not while it's being checked or unpacked, which would begin again).
pub fn queue_first(q: Queued) {
    k(|k| {
        k.queue.retain(|x| !x.same(&q));
        let at = k.queue.iter().position(Queued::is_download).unwrap_or(k.queue.len());
        k.queue.insert(at, q);
    });
    let stop = ME.with_borrow(|me| {
        me.job.as_ref().is_some_and(|j| {
            (j.piece.is_some() || j.area.is_some()) && !matches!(j.phase, MapPhase::Checking | MapPhase::Unpacking)
        })
    });
    if stop {
        stop_job();
    }
}
/// The job under way concerns this piece's files (a download, a move, an area of the height map, setting up search).
pub fn busy_with(place: MapPlace) -> bool {
    ME.with_borrow(|me| {
        me.job.as_ref().is_some_and(|j| {
            j.phase != MapPhase::Waiting
                && j.phase != MapPhase::Error
                && (j.piece.is_some_and(|p| p.as_str() == place.as_str())
                    || j.moving == Some(place)
                    || (place == MapPlace::Terrain && j.area.is_some())
                    || (place == MapPlace::Search && j.photon.is_some()))
        })
    })
}
/// The speed limit in bytes a second (0: none).
pub fn mb() -> f64 {
    k(|k| k.rate.max(0.0)) * 1e6
}

/// Inside the night hours (or none set).
pub fn may_run() -> bool {
    let n = k(|k| k.night.clone());
    if !n.on || n.from == n.to {
        return true;
    }
    let h = Local::now().hour() as i64;
    if n.from < n.to { h >= n.from && h < n.to } else { h >= n.from || h < n.to }
}
/// When the night hours begin next.
pub fn next_start() -> i64 {
    let from = k(|k| k.night.from) as u32;
    let now = Local::now();
    let day = now.date_naive();
    let at = |d: chrono::NaiveDate| {
        d.and_hms_opt(from.min(23), 0, 0)
            .and_then(|t| Local.from_local_datetime(&t).earliest())
            .map_or(js::now() + 3_600_000, |t| t.timestamp_millis())
    };
    let t = at(day);
    if t <= now.timestamp_millis() { at(day.succ_opt().unwrap_or(day)) } else { t }
}
