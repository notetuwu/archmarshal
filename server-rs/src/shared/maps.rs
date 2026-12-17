// Settings → Map data (src/MapsSettings.tsx, server/maps/): map data of the whole planet on a folder of the person's (a
// big hard drive), for the trip planner and the map app to use without the internet.
// - The street map, OpenStreetMap's raw data and search are downloaded whole (one file each, 60 to 140 GB).
// - The height map (Mapterhorn, 9.9 TB in full) isn't: its tiles are fetched as the map shows them and kept, and an
//   area can be saved ahead of time for when there's no internet.
// - Routing and timetables are made here from the raw data, later.
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

str_enum! {
    /// The pieces downloaded whole, in the order they're listed.
    pub enum MapPiece { Tiles = "tiles", Osm = "osm", Search = "search" }
}
pub const MAP_PIECES: &[MapPiece] = MapPiece::ALL;
str_enum! {
    /// What can be kept in a folder of its own: the pieces, and the height map's kept tiles.
    pub enum MapPlace { Tiles = "tiles", Osm = "osm", Search = "search", Terrain = "terrain" }
}
pub const MAP_PLACES: &[MapPlace] = MapPlace::ALL;

str_enum! {
    pub enum DiskKind { Ssd = "ssd", Hdd = "hdd", Unknown = "unknown" }
}
/// A folder's disk: free bytes, its size (None: unknown), and whether it's an SSD or a hard disk.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct MapDisk {
    pub free: Option<i64>,
    pub size: Option<i64>,
    pub kind: DiskKind,
}
/// The Java Photon runs with: its java.exe (None: none fitting found), its version, and whether it's the portable
/// one in `<search folder>/java`.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct MapJava {
    pub found: Option<String>,
    pub version: Option<String>,
    pub portable: bool,
}
str_enum! {
    pub enum PhotonState {
        None = "none", SettingUp = "setting-up", Starting = "starting", Running = "running", Stopped = "stopped",
        Error = "error",
    }
}
/// Photon, the search server that answers from the downloaded search database (`search/photon_data`).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct MapPhoton {
    pub java: MapJava,
    pub state: PhotonState,
    /// Why it stopped or what went wrong (error), else "".
    pub note: String,
    /// The port on 127.0.0.1 it listens on, while it runs.
    pub port: Option<i64>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct MapHave {
    pub version: String,
    pub bytes: i64,
    pub at: i64,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct MapPieceState {
    pub id: MapPiece,
    /// Roughly how big (bytes), until the real size is known.
    pub about: i64,
    pub have: Option<MapHave>,
    /// Waiting in the queue, or under way (`job`).
    pub queued: bool,
    /// Bytes of it already here as a partial file.
    pub partial: i64,
}
/// An area whose height map is kept for offline use.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MapArea {
    pub id: String,
    pub name: String,
    /// West, south, east, north, in degrees.
    #[serde(serialize_with = "crate::shared::num::list")]
    pub bounds: [f64; 4],
    /// Up to which zoom (Mapterhorn has up to 18 where a country's laser survey is open).
    pub max_zoom: i64,
    pub tiles: i64,
    pub bytes: i64,
    /// Tiles still to get (0: all here).
    pub left: i64,
    pub at: i64,
}
str_enum! {
    pub enum PhotonPart { Java = "java", Jar = "jar" }
}
str_enum! {
    /// looking (what's needed), downloading, checking (the checksum), unpacking, moving, installing (Java, by
    /// winget), waiting (for the night, or to try again), error.
    pub enum MapPhase {
        Looking = "looking", Downloading = "downloading", Checking = "checking", Unpacking = "unpacking",
        Moving = "moving", Installing = "installing", Waiting = "waiting", Error = "error",
    }
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct MapJob {
    /// A piece, an area of the height map, a piece's files moving to another folder, or setting up search (Photon).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub piece: Option<MapPiece>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub area: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default, rename = "move")]
    pub moving: Option<MapPlace>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub photon: Option<PhotonPart>,
    pub phase: MapPhase,
    pub done: i64,
    pub total: i64,
    #[serde(serialize_with = "crate::shared::num::f")]
    pub rate: f64,
    /// Why it waits, or what went wrong.
    pub note: String,
    /// When it goes on by itself (waiting).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub until: Option<i64>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct MapMove {
    pub place: MapPlace,
    pub to: Option<String>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct MapNight {
    pub on: bool,
    pub from: i64,
    pub to: i64,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct MapTerrain {
    pub tiles: i64,
    pub bytes: i64,
    pub areas: Vec<MapArea>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct MapUrls {
    pub tiles: String,
    pub terrain: String,
    /// Photon's /api and /reverse under it; None while Photon isn't running.
    pub search: Option<String>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct MapsState {
    /// The folder the map data goes to (None: not chosen yet).
    pub folder: Option<String>,
    /// Free bytes on its disk, and the disk's size (None: unknown).
    pub free: Option<i64>,
    pub disk: Option<i64>,
    /// A folder of its own for a piece (None: `folder`). Set with PUT /api/maps { folders: { search: "…" } }.
    pub folders: BTreeMap<MapPlace, Option<String>>,
    /// The disk each piece's folder is on.
    pub disks: BTreeMap<MapPlace, MapDisk>,
    /// Moves waiting in the queue: a piece's files going to another folder (to: None, the main folder).
    pub moves: Vec<MapMove>,
    /// The speed limit of background downloads, MB a second (0: none).
    #[serde(serialize_with = "crate::shared::num::f")]
    pub rate: f64,
    /// Only download between these hours (0–23, this computer's time), when on.
    pub night: MapNight,
    /// Paused by the person: nothing downloads in the background.
    pub paused: bool,
    pub pieces: Vec<MapPieceState>,
    /// The height map: tiles kept so far (counted when asked), and the areas saved for offline.
    pub terrain: MapTerrain,
    pub job: Option<MapJob>,
    pub photon: MapPhoton,
    /// Where the map data is served, for the trip planner and the map app.
    pub urls: MapUrls,
}
