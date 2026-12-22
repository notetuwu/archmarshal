// The portal's HTTP server (server.rs: who may ask what, and the WebSockets) and its API: the routes in groups, each
// asked in turn (api.rs), what they share (respond.rs), the built page (static_files.rs) and the wallpaper.
mod api;
mod app_icons;
mod app_routes;
mod chat_routes;
mod code_routes;
mod google_routes;
mod mail_actions;
mod mail_routes;
mod respond;
mod server;
mod service_routes;
mod settings_routes;
mod share_routes;
mod static_files;
#[cfg(test)]
mod tests;
mod wallpaper;

pub use respond::{from_page, refused};
pub use server::handler;
pub use wallpaper::wallpaper_file;

#[derive(Clone, Debug)]
pub struct WallFile {
    pub file: std::path::PathBuf,
    pub kind: String,
    pub size: u64,
}
