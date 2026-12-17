// The queue's routes:
//   POST   /api/maps/move { place, to }      move a piece's files to another folder (to: null, the main one), queued
//   DELETE /api/maps/move/:place             take that move out of the queue
//   POST   /api/maps/pieces/:piece           queue a piece (or its newer version)
//   DELETE /api/maps/pieces/:piece           take it out of the queue, and its partial file with it
//   DELETE /api/maps/pieces/:piece/files     delete the downloaded files
//   POST   /api/maps/areas { name, bounds, maxZoom }   save an area's height map for offline
//   DELETE /api/maps/areas/:id               forget the area (its tiles stay: other areas and the map use them too)
//   GET    /api/maps/place?q=                places by name with their bounds (Nominatim), to pick an area
//   POST   /api/maps/photon { java? }, /photon/start, /photon/stop, DELETE /api/maps/photon   (routes_photon.rs)
use super::fetch::{AGENT, client};
use super::photon::stop_photon;
use super::plan::{busy_with, queue_first};
use super::queue::poke;
use super::routes_settings::full;
use super::sources::file_of;
use super::state::{ME, Queued, dir_of, k, save, set_job, stop_job};
use super::terrain_areas::{AREA_LIMIT, count_tiles};
use super::terrain_source::MAX_ZOOM;
use super::view::state;
use crate::base::*;
use crate::shared::maps::*;
use crate::shared::num::N;
use std::path::Path;

fn ok() -> Handled {
    reply::reply(200, &state())
}
fn no(status: u16, message: &str) -> Handled {
    reply::reply(status, &json!({ "error": message }))
}
/// Takes a job out of the queue, and stops it when it's the one under way.
fn take_out(q: &Queued) {
    let first = k(|k| {
        let first = k.queue.first().cloned();
        k.queue.retain(|x| !x.same(q));
        first
    });
    if first.is_some_and(|f| f.same(q)) {
        stop_job();
        set_job(None);
    }
}

pub async fn handle(req: &Rc<Req>, m: &str, p: &str) -> Handled {
    if let Some(c) = re!(r"^/api/maps/pieces/(\w+)(/files)?$").captures(p) {
        if let Some(piece) = MapPiece::parse(&c[1]) {
            let place = MapPlace::parse(piece.as_str()).unwrap_or_default();
            let (dir, files) = (dir_of(place), c.get(2).is_some());
            if m == "POST" && !files {
                if dir.is_none() {
                    return no(400, "Choose a folder for map data first.");
                }
                k(|k| {
                    if !k.queue.iter().any(|q| q.same(&Queued::Piece(piece))) {
                        k.queue.push(Queued::Piece(piece));
                    }
                });
                save()?;
                poke();
                return ok();
            }
            if m == "DELETE" && !files {
                take_out(&Queued::Piece(piece));
                if let Some(d) = &dir {
                    let _ = std::fs::remove_file(format!("{}.part", files::text(Path::new(d).join(file_of(piece)))));
                }
                k(|k| k.parts.shift_remove(&piece));
                save()?;
                poke();
                return ok();
            }
            if m == "DELETE" && files {
                if busy_with(place) {
                    return no(409, "It's downloading: stop it first.");
                }
                if let Some(d) = &dir {
                    if piece == MapPiece::Search {
                        k(|k| k.photon.on = false);
                        stop_photon().await;
                    }
                    let _ = std::fs::remove_file(Path::new(d).join(file_of(piece)));
                    if piece == MapPiece::Search {
                        let _ = std::fs::remove_dir_all(Path::new(d).join("search").join("photon_data"));
                    }
                }
                k(|k| k.have.shift_remove(&piece));
                save()?;
                return ok();
            }
        }
    }
    if p == "/api/maps/areas" && m == "POST" {
        return super::routes_areas::add_area(req).await;
    }
    if let Some(c) = re!(r"^/api/maps/areas/(\w+)$").captures(p).filter(|_| m == "DELETE") {
        let id = c[1].to_string();
        take_out(&Queued::Area(id.clone()));
        k(|k| k.areas.retain(|a| a.id != id));
        save()?;
        poke();
        return ok();
    }
    if p == "/api/maps/move" && m == "POST" {
        let b = req.json().await?;
        let Some(place) = b["place"].as_str().and_then(MapPlace::parse) else {
            return no(400, "There's no such piece.");
        };
        let to = if b["to"].is_null() && b.get("to").is_some() { Some(None) } else { full(&b["to"]).map(Some) };
        let Some(to) = to else { return no(400, "That isn't a full path.") };
        if to.is_none() && k(|k| k.folder.is_none()) {
            return no(400, "Choose a folder for map data first.");
        }
        if busy_with(place) && ME.with_borrow(|me| me.job.as_ref().is_none_or(|j| j.moving.is_none())) {
            return no(409, "It's downloading: stop it first.");
        }
        if let Some(t) = &to {
            std::fs::create_dir_all(t)?;
        }
        queue_first(Queued::Move(place, to));
        save()?;
        poke();
        return ok();
    }
    if let Some(c) = re!(r"^/api/maps/move/(\w+)$").captures(p).filter(|_| m == "DELETE") {
        let place = MapPlace::parse(&c[1]);
        if place.is_some() && ME.with_borrow(|me| me.job.as_ref().is_some_and(|j| j.moving == place)) {
            stop_job();
            set_job(None);
        }
        if let Some(place) = place {
            k(|k| k.queue.retain(|q| !q.same(&Queued::Move(place, None))));
        }
        save()?;
        poke();
        return ok();
    }
    if p == "/api/maps/place" && m == "GET" {
        return super::routes_areas::find_place(req).await;
    }
    super::routes_photon::handle(req, m, p).await
}
