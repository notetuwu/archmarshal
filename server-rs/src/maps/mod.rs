// Settings → Map data (shared/maps.rs says what it is): the folder, the queue of downloads that runs in the background
// (one at a time: it's one hard drive), the speed limit and the night hours, and the routes the maps read from.
//
//   GET    /api/maps                         → MapsState
//   PUT    /api/maps { folder?, move?, folders?, rate?, night?, paused? } → MapsState      (routes_settings.rs)
//   POST   /api/maps/move, /pieces/:piece, /areas …, GET /api/maps/place                   (routes_queue.rs)
//   POST   /api/maps/photon { java? }, /photon/start, /stop, DELETE /api/maps/photon       (routes_photon.rs)
//   GET    /api/maps/terrain/:z/:x/:y.webp, /api/maps/files/tiles/planet.pmtiles, /api/maps/search/…   (routes.rs)
//
// Each piece may have a folder of its own (`folders`, None: the main `folder`): downloads, unpacking, the height map's
// tiles, deleting and the routes all use the piece's own. Moves, and setting up search, go ahead of downloads in the
// queue (a download under way stops for them and goes on afterwards), and don't wait for the night hours or a pause.
//
// Kept in DATA/maps.json. A download under way when the server stops goes on from where it was when it starts again.
mod budget;
mod disks;
mod fetch;
mod jobs;
mod moving;
mod photon;
mod plan;
mod pmtiles;
mod pmtiles_format;
mod queue;
mod queued;
mod routes;
mod routes_areas;
mod routes_photon;
mod routes_queue;
mod routes_settings;
mod search;
mod sources;
mod state;
mod terrain;
mod terrain_areas;
mod terrain_source;
#[cfg(test)]
mod tests;
mod view;

pub use disks::space_of;
pub use routes::handle_maps;
pub use search::start_maps;

/// Ends search (Photon) as the server ends.
pub fn end_all() {
    photon::end_all();
}
