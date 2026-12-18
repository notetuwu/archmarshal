// What Settings → Map data is shown (GET /api/maps): the folders and their disks, the pieces, the queue, search.
use super::disks::{kind_of, space_of};
use super::photon::{jar_in, photon_now};
use super::sources::{about, file_of};
use super::state::{ME, Queued, dir_of, k};
use super::terrain_source::KEPT_LATELY;
use crate::shared::maps::*;
use std::path::Path;

fn photon_state() -> MapPhoton {
    let dir = dir_of(MapPlace::Search);
    let now = photon_now();
    let (java, job_photon) = ME.with_borrow(|me| {
        let j = me.java.as_ref().map_or_else(MapJava::default, |(j, _)| MapJava {
            found: j.found.clone(),
            version: j.version.clone(),
            portable: j.portable,
        });
        (j, me.job.as_ref().is_some_and(|j| j.photon.is_some()))
    });
    let setting_up = k(|k| k.queue.iter().any(|q| matches!(q, Queued::Photon(_)))) || job_photon;
    let state = if setting_up {
        PhotonState::SettingUp
    } else if now.state == PhotonState::Error {
        PhotonState::Error
    } else if dir.as_deref().and_then(jar_in).is_none() {
        PhotonState::None
    } else {
        now.state
    };
    MapPhoton {
        java,
        state,
        note: if state == PhotonState::Error { now.note } else { String::new() },
        port: if state == PhotonState::Running { now.port.map(i64::from) } else { None },
    }
}

pub fn state() -> MapsState {
    let photon = photon_state();
    let (folder, rate, night, paused, have, queue, kept, areas) = k(|k| {
        (
            k.folder.clone(),
            k.rate,
            k.night.clone(),
            k.paused,
            k.have.clone(),
            k.queue.clone(),
            k.kept.clone(),
            k.areas.clone(),
        )
    });
    let own = |p: MapPlace| k(|k| k.folders.get(&p).cloned().flatten().filter(|s| !s.is_empty()));
    let (free, disk) = space_of(folder.as_deref());
    let lately = KEPT_LATELY.get();
    let search = (photon.state == PhotonState::Running).then(|| "/api/maps/search".to_string());
    MapsState {
        free,
        disk,
        folders: MAP_PLACES.iter().map(|p| (*p, own(*p))).collect(),
        disks: MAP_PLACES
            .iter()
            .map(|p| {
                let d = dir_of(*p);
                let (free, size) = space_of(d.as_deref());
                (*p, MapDisk { free, size, kind: kind_of(d.as_deref()) })
            })
            .collect(),
        moves: queue
            .iter()
            .filter_map(|q| match q {
                Queued::Move(place, to) => Some(MapMove { place: *place, to: to.clone() }),
                _ => None,
            })
            .collect(),
        rate,
        night,
        paused,
        pieces: MAP_PIECES
            .iter()
            .map(|id| {
                let partial = dir_of(MapPlace::parse(id.as_str()).unwrap_or_default()).map_or(0, |d| {
                    let part = format!("{}.part", crate::base::files::text(Path::new(&d).join(file_of(*id))));
                    std::fs::metadata(part).map_or(0, |m| m.len() as i64)
                });
                MapPieceState {
                    id: *id,
                    about: about(*id),
                    have: have.get(id).cloned(),
                    queued: queue.iter().any(|q| q.same(&Queued::Piece(*id))),
                    partial,
                }
            })
            .collect(),
        terrain: MapTerrain { tiles: kept.tiles + lately.0, bytes: kept.bytes + lately.1, areas },
        job: ME.with_borrow(|me| me.job.clone()),
        photon,
        urls: MapUrls {
            tiles: "/api/maps/files/tiles/planet.pmtiles".into(),
            terrain: "/api/maps/terrain/{z}/{x}/{y}.webp".into(),
            search,
        },
        folder,
    }
}
