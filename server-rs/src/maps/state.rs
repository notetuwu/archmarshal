// What Settings → Map data keeps (DATA/maps.json) and what the queue is doing now: read once, written whole after each
// change. A download under way when the server stops goes on from where it was when it starts again.
use super::photon::JavaFound;
use super::terrain_source::KEPT_LATELY;
use crate::base::*;
use crate::shared::maps::*;
use crate::store;
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use std::cell::RefCell;
use std::path::PathBuf;

/// How setting up search finds its Java.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum How {
    Found,
    Portable,
    Install,
}
/// One thing in the queue: a piece, an area of the height map, a piece's files to another folder, or setting up search.
#[derive(Clone, Debug, PartialEq)]
pub enum Queued {
    Piece(MapPiece),
    Area(String),
    Move(MapPlace, Option<String>),
    Photon(How),
}
impl Queued {
    /// The same job (a move is the same move whatever its folder).
    pub fn same(&self, b: &Queued) -> bool {
        match (self, b) {
            (Queued::Piece(a), Queued::Piece(b)) => a == b,
            (Queued::Area(a), Queued::Area(b)) => a == b,
            (Queued::Move(a, _), Queued::Move(b, _)) => a == b,
            (Queued::Photon(_), Queued::Photon(_)) => true,
            _ => false,
        }
    }
    pub fn is_download(&self) -> bool {
        matches!(self, Queued::Piece(_) | Queued::Area(_))
    }
}
impl Serialize for Queued {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        match self {
            Queued::Piece(p) => json!({ "piece": p }),
            Queued::Area(a) => json!({ "area": a }),
            Queued::Move(p, to) => json!({ "move": p, "to": to }),
            Queued::Photon(h) => json!({ "photon": h }),
        }
        .serialize(s)
    }
}
impl<'de> Deserialize<'de> for Queued {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        let v = Value::deserialize(d)?;
        fn get<T: serde::de::DeserializeOwned>(v: &Value, k: &str) -> Option<T> {
            v.get(k).cloned().and_then(|x| serde_json::from_value(x).ok())
        }
        if let Some(p) = get::<MapPiece>(&v, "piece") {
            return Ok(Queued::Piece(p));
        }
        if let Some(a) = v.get("area").and_then(Value::as_str) {
            return Ok(Queued::Area(a.into()));
        }
        if let Some(p) = get::<MapPlace>(&v, "move") {
            return Ok(Queued::Move(p, v.get("to").and_then(Value::as_str).map(Into::into)));
        }
        if let Some(h) = get::<How>(&v, "photon") {
            return Ok(Queued::Photon(h));
        }
        Err(serde::de::Error::custom("not a job of the queue"))
    }
}

/// Search (Photon): kept running while Archmarshal runs (on); the Java it runs with, the port it had, and its
/// process (to end one left behind when Archmarshal was ended hard).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct KeptPhoton {
    pub on: bool,
    pub java: Option<String>,
    pub port: Option<i64>,
    pub pid: Option<i64>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Count {
    pub tiles: i64,
    pub bytes: i64,
}
#[derive(Clone, Debug, Serialize)]
pub struct Kept {
    pub folder: Option<String>,
    /// A folder of a piece's own (missing or None: `folder`).
    pub folders: IndexMap<MapPlace, Option<String>>,
    pub photon: KeptPhoton,
    #[serde(serialize_with = "crate::shared::num::f")]
    pub rate: f64,
    pub night: MapNight,
    pub paused: bool,
    pub queue: Vec<Queued>,
    pub have: IndexMap<MapPiece, MapHave>,
    /// The version a partial file belongs to: a newer one throws it away.
    pub parts: IndexMap<MapPiece, String>,
    pub areas: Vec<MapArea>,
    /// Height map tiles kept, counted as they come.
    pub kept: Count,
}
impl Default for Kept {
    fn default() -> Kept {
        Kept {
            folder: None,
            folders: IndexMap::new(),
            photon: KeptPhoton::default(),
            rate: 0.0,
            night: MapNight { on: false, from: 1, to: 7 },
            paused: false,
            queue: vec![],
            have: IndexMap::new(),
            parts: IndexMap::new(),
            areas: vec![],
            kept: Count::default(),
        }
    }
}
/// Each part as the file has it, or as a fresh one when it can't be read.
fn read(v: &Value) -> Kept {
    let mut k = Kept::default();
    fn put<T: serde::de::DeserializeOwned>(v: &Value, key: &str, to: &mut T) {
        if let Some(Ok(x)) = v.get(key).cloned().map(serde_json::from_value) {
            *to = x;
        }
    }
    put(v, "folder", &mut k.folder);
    put(v, "folders", &mut k.folders);
    put(v, "photon", &mut k.photon);
    put(v, "rate", &mut k.rate);
    put(v, "night", &mut k.night);
    put(v, "paused", &mut k.paused);
    if let Some(q) = v.get("queue").and_then(Value::as_array) {
        k.queue = q.iter().filter_map(|x| serde_json::from_value(x.clone()).ok()).collect();
    }
    put(v, "have", &mut k.have);
    put(v, "parts", &mut k.parts);
    if let Some(a) = v.get("areas").and_then(Value::as_array) {
        k.areas = a.iter().filter_map(|x| serde_json::from_value(x.clone()).ok()).collect();
    }
    put(v, "kept", &mut k.kept);
    k
}

#[derive(Default)]
pub struct Me {
    pub kept: Option<Kept>,
    pub job: Option<MapJob>,
    pub ctrl: Option<Signal>,
    pub running: bool,
    /// The Java last found for search, and when.
    pub java: Option<(JavaFound, i64)>,
}
thread_local! {
    pub static ME: RefCell<Me> = RefCell::default();
    /// Wakes the queue from its wait (`poke`).
    pub static WAKE: Rc<tokio::sync::Notify> = Rc::default();
}
fn file() -> PathBuf {
    store::data().join("maps.json")
}
/// The kept settings and queue, to read or change (read from the file the first time).
pub fn k<T>(f: impl FnOnce(&mut Kept) -> T) -> T {
    ME.with_borrow_mut(|me| {
        let k = me.kept.get_or_insert_with(|| {
            std::fs::read(file())
                .ok()
                .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
                .map_or_else(Kept::default, |v| read(&v))
        });
        f(k)
    })
}
/// The job under way.
pub fn job() -> Option<MapJob> {
    ME.with_borrow(|me| me.job.clone())
}
pub fn set_job(j: Option<MapJob>) {
    ME.with_borrow_mut(|me| me.job = j);
}
/// Stops what's under way (it goes on from where it was, later).
pub fn stop_job() {
    if let Some(c) = ME.with_borrow(|me| me.ctrl.clone()) {
        c.abort("This operation was aborted");
    }
}
pub fn save() -> Res {
    let text = k(|k| {
        // (The tiles the map fetched lately join the count.)
        let l = KEPT_LATELY.take();
        k.kept = Count { tiles: k.kept.tiles + l.0, bytes: k.kept.bytes + l.1 };
        let mut out = Vec::new();
        let mut s =
            serde_json::Serializer::with_formatter(&mut out, serde_json::ser::PrettyFormatter::with_indent(b" "));
        k.serialize(&mut s).map(|_| out)
    })?;
    files::write_whole(&file(), &text)
}
/// The same where an error has nowhere to go but the log.
pub fn save_or_say() {
    if let Err(e) = save() {
        eprintln!("[maps] {}", e.message);
    }
}

/// The folder a piece (or the height map) is kept in: its own, else the main one.
pub fn dir_of(place: MapPlace) -> Option<String> {
    k(|k| k.folders.get(&place).cloned().flatten().filter(|s| !s.is_empty()).or_else(|| k.folder.clone()))
}
/// Whether a piece's data is in a folder (search: unpacked; the height map: any tile kept).
pub fn has_data(place: MapPlace, dir: Option<&str>) -> bool {
    let Some(dir) = dir.filter(|d| !d.is_empty()) else { return false };
    let d = PathBuf::from(dir);
    match place {
        MapPlace::Search => d.join("search").join("photon_data").exists(),
        MapPlace::Terrain => d.join("terrain").join("tiles").exists(),
        MapPlace::Tiles => d.join(super::sources::file_of(MapPiece::Tiles)).exists(),
        MapPlace::Osm => d.join(super::sources::file_of(MapPiece::Osm)).exists(),
    }
}
pub fn same_path(a: Option<&str>, b: Option<&str>) -> bool {
    match (a.filter(|s| !s.is_empty()), b.filter(|s| !s.is_empty())) {
        (Some(a), Some(b)) => {
            files::text(files::resolve(a)).to_lowercase() == files::text(files::resolve(b)).to_lowercase()
        }
        _ => false,
    }
}
pub fn piece_of(place: MapPlace) -> Option<MapPiece> {
    MapPiece::parse(place.as_str())
}
