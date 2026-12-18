// GET /api/maps and PUT /api/maps { folder?, move?, folders?, rate?, night?, paused? }: the settings of map data.
// (folder: the main folder, with move: true the files there go along; folders: { tiles?, osm?, search?, terrain? }, a
// folder of a piece's own, null for the main one: its files stay where they were.)
use super::disks::look_at;
use super::plan::{busy_with, forget, queue_first};
use super::queue::poke;
use super::search::refresh_java;
use super::state::{ME, Queued, dir_of, has_data, k, same_path, save, stop_job};
use super::view::state;
use crate::base::*;
use crate::shared::maps::*;

/// path.isAbsolute
pub fn is_absolute(p: &str) -> bool {
    if cfg!(windows) {
        p.starts_with('/') || p.starts_with('\\') || re!(r"^[A-Za-z]:[\\/]").is_match(p)
    } else {
        p.starts_with('/')
    }
}
/// A full path, resolved; None when it isn't one.
pub fn full(v: &Value) -> Option<String> {
    let s = v.as_str()?.trim();
    is_absolute(s).then(|| files::text(files::resolve(s)))
}
fn bad(message: String) -> Handled {
    reply::reply(400, &json!({ "error": message }))
}

pub async fn handle(req: &Rc<Req>, m: &str, p: &str) -> Handled {
    if p != "/api/maps" {
        return Ok(None);
    }
    if m == "GET" {
        // (What kind of disk each folder is on, and Java for search once it's downloaded, asked now and then.)
        look_at(&MAP_PLACES.iter().map(|p| dir_of(*p)).collect::<Vec<_>>(), 6000).await;
        let stale = ME.with_borrow(|me| me.java.as_ref().is_none_or(|(_, at)| js::now() - at > 300_000));
        if k(|k| k.have.contains_key(&MapPiece::Search)) && stale {
            refresh_java(dir_of(MapPlace::Search).as_deref()).await;
        }
        return reply::reply(200, &state());
    }
    if m != "PUT" {
        return Ok(None);
    }
    let b = req.json().await?;
    if b["folder"].is_string() {
        let Some(f) = full(&b["folder"]) else { return bad("That isn't a full path.".into()) };
        std::fs::create_dir_all(&f)?;
        let old = k(|k| k.folder.clone());
        if !same_path(old.as_deref(), Some(&f)) {
            for place in MAP_PLACES.iter().copied() {
                if k(|k| k.folders.get(&place).is_some_and(|x| x.as_deref().is_some_and(|s| !s.is_empty()))) {
                    continue;
                }
                // (Moved along: the piece stays where it is until its files are all in the new folder.)
                if b["move"] == json!(true) && has_data(place, old.as_deref()) && !busy_with(place) {
                    k(|k| k.folders.insert(place, old.clone()));
                    queue_first(Queued::Move(place, None));
                } else {
                    if busy_with(place) {
                        stop_job();
                    }
                    forget(place, Some(&f));
                }
            }
        }
        k(|k| k.folder = Some(f));
    }
    if let Some(fs) = b["folders"].as_object() {
        let wrong =
            fs.iter().find(|(place, v)| MapPlace::parse(place).is_none() || (!v.is_null() && full(v).is_none()));
        if let Some((place, _)) = wrong {
            return bad(format!("That isn't a full path: {place}."));
        }
        for (place, v) in fs {
            let place = MapPlace::parse(place).unwrap_or_default();
            let f = if v.is_null() { None } else { full(v) };
            if let Some(f) = &f {
                std::fs::create_dir_all(f)?;
            }
            let before = dir_of(place);
            let after = f.clone().or_else(|| k(|k| k.folder.clone()));
            k(|k| match &f {
                Some(f) => _ = k.folders.insert(place, Some(f.clone())),
                None => _ = k.folders.shift_remove(&place),
            });
            if !same_path(before.as_deref(), after.as_deref()) {
                if busy_with(place) {
                    stop_job();
                }
                k(|k| k.queue.retain(|q| !q.same(&Queued::Move(place, None))));
                forget(place, after.as_deref());
            }
        }
    }
    if let Some(r) = b["rate"].as_f64().filter(|r| (0.0..=10_000.0).contains(r)) {
        k(|k| k.rate = r);
    }
    if b["night"].is_object() || b["night"].is_array() {
        let n = &b["night"];
        let h = |v: &Value, d: i64| {
            v.as_f64().filter(|x| x.fract() == 0.0 && (0.0..=23.0).contains(x)).map_or(d, |x| x as i64)
        };
        k(|k| {
            k.night =
                MapNight { on: js::truthy(&n["on"]), from: h(&n["from"], k.night.from), to: h(&n["to"], k.night.to) }
        });
    }
    if let Some(paused) = b["paused"].as_bool() {
        k(|k| k.paused = paused);
        if paused {
            stop_job();
        }
    }
    save()?;
    poke();
    reply::reply(200, &state())
}
