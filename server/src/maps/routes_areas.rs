// An area of the height map saved for offline (POST /api/maps/areas), and places by name to pick one from
// (GET /api/maps/place, Nominatim).
use super::fetch::{AGENT, client};
use super::queue::poke;
use super::state::{Queued, dir_of, k, save};
use super::terrain_areas::{AREA_LIMIT, count_tiles};
use super::terrain_source::MAX_ZOOM;
use super::view::state;
use crate::base::*;
use crate::shared::maps::*;
use crate::shared::num::N;

fn ok() -> Handled {
    reply::reply(200, &state())
}
fn no(status: u16, message: &str) -> Handled {
    reply::reply(status, &json!({ "error": message }))
}

pub async fn add_area(req: &Rc<Req>) -> Handled {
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

pub async fn find_place(req: &Rc<Req>) -> Handled {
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
