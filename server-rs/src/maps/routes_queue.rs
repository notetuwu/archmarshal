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
        return add_area(req).await;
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
        return find_place(req).await;
    }
    super::routes_photon::handle(req, m, p).await
}

async fn add_area(req: &Rc<Req>) -> Handled {
    let b = req.json().await?;
    let bounds: Option<[f64; 4]> = b["bounds"]
        .as_array()
        .filter(|a| a.len() == 4 && a.iter().all(|n| n.as_f64().is_some_and(f64::is_finite)))
        .map(|a| [0, 1, 2, 3].map(|i| a[i].as_f64().unwrap_or(0.0)));
    let Some(bounds) = bounds
        .filter(|b| !(b[0] < -180.0 || b[2] > 180.0 || b[1] < -90.0 || b[3] > 90.0 || b[0] >= b[2] || b[1] >= b[3]))
    else {
        return no(400, "Those aren't an area's bounds.");
    };
    let max_zoom = b["maxZoom"]
        .as_f64()
        .filter(|z| z.fract() == 0.0)
        .map_or(MAX_ZOOM as i64, |z| z.clamp(0.0, MAX_ZOOM as f64) as i64);
    if dir_of(MapPlace::Terrain).is_none() {
        return no(400, "Choose a folder for map data first.");
    }
    let n = count_tiles(&bounds, max_zoom as u32);
    if n > AREA_LIMIT {
        let m = js::num((n / 1e6).round());
        return no(
            400,
            &format!("That's {m} million tiles: too big for one area. Pick a smaller area or a lower detail."),
        );
    }
    let id: String = js::random(8).iter().map(|b| char::from_digit(u32::from(*b) % 36, 36).unwrap_or('0')).collect();
    let name = if js::truthy(&b["name"]) { js::text(&b["name"]) } else { "Area".into() };
    let area = MapArea {
        id: id.clone(),
        name: js::cut(&name, 120).to_string(),
        bounds,
        max_zoom,
        tiles: 0,
        bytes: 0,
        left: n as i64,
        at: js::now(),
    };
    k(|k| {
        k.areas.push(area);
        k.queue.push(Queued::Area(id));
    });
    save()?;
    poke();
    ok()
}

async fn find_place(req: &Rc<Req>) -> Handled {
    let q = req.q("q");
    let q = js::cut(js::trim(&q), 200).to_string();
    if q.is_empty() {
        return reply::reply(200, &json!({ "places": [] }));
    }
    let u = format!("https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q={}", js::encode(&q));
    let r = client().get(&u).header("user-agent", AGENT).timeout(std::time::Duration::from_secs(15)).send().await?;
    if !r.status().is_success() {
        bail!("Nominatim answered {}.", r.status().as_u16());
    }
    let got: Value = r.json().await?;
    let places: Vec<Value> = got
        .as_array()
        .into_iter()
        .flatten()
        .map(|x| {
            let bb: Vec<f64> = (0..4).map(|i| js::number(&x["boundingbox"][i])).collect();
            let bounds = [bb[2], bb[0], bb[3], bb[1]];
            let tiles: Vec<N> = (14..=18).map(|z| N(count_tiles(&bounds, z))).collect();
            json!({ "name": x["display_name"], "kind": x["type"], "bounds": bounds.map(N), "tiles": tiles })
        })
        .collect();
    reply::reply(200, &json!({ "places": places }))
}
