// The apps of the catalog: where each is got from, how it's built and started, and where it's put.
use std::path::PathBuf;

pub(super) struct CatalogApp {
    /// The id its manifest gives (how one that's in the list already is recognised).
    pub(super) id: &'static str,
    pub(super) name: &'static str,
    pub(super) description: &'static str,
    pub(super) icon: &'static str,
    /// Its GitHub page; cloned from there.
    pub(super) repo: &'static str,
    /// Where it answers once started.
    pub(super) url: &'static str,
    /// Run in its folder after downloading, in order.
    pub(super) build: &'static [&'static str],
    /// Starts it (in its folder).
    pub(super) start: &'static str,
}
pub(super) const CATALOG: &[CatalogApp] = &[CatalogApp {
    id: "trip",
    name: "Trip planner",
    icon: "map",
    description: "Plans trips day by day on a map: routes, stays, costs and bookings.",
    repo: "https://github.com/notetuwu/trip-planner",
    url: "http://127.0.0.1:5173",
    build: &["npm install", "npm run build"],
    start: "node dist/server/main.js",
}];

pub(super) fn dir_of(a: &CatalogApp) -> PathBuf {
    crate::store::data().join("apps").join(a.repo.rsplit('/').next().unwrap_or(""))
}
pub(super) fn installed(a: &CatalogApp) -> bool {
    dir_of(a).join(".git").exists()
}
