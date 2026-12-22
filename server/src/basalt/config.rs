// What Settings says of Basalt: its engine's program, the port it serves on, and the model packs on this computer.
use crate::store::read_settings;
use std::path::{Path, PathBuf};

/// Only a Basalt at a local address is started or stopped from here.
pub fn local_port() -> u16 {
    let url = read_settings().ai.basalt_url.clone();
    re!(r"^http://(?:127\.0\.0\.1|localhost):(\d+)$").captures(&url).and_then(|c| c[1].parse::<u16>().ok()).unwrap_or(0)
}
/// The engine's folder, when one is set.
pub fn folder() -> Option<PathBuf> {
    let dir = read_settings().ai.basalt_dir.clone();
    (!dir.is_empty()).then(|| PathBuf::from(dir))
}
/// The engine's program in that folder, when it's there.
pub fn program() -> Option<PathBuf> {
    let name = if cfg!(windows) { "basalt.exe" } else { "basalt" };
    Some(folder()?.join("bin").join(name)).filter(|p| p.is_file())
}

#[derive(Clone, Debug, PartialEq)]
pub struct Pack {
    /// The file's name without its ending: what the model is served and picked as.
    pub name: String,
    pub path: PathBuf,
    pub size: u64,
}
fn pack(path: &Path) -> Option<Pack> {
    let is = path.extension().is_some_and(|e| e.eq_ignore_ascii_case("basalt"));
    let meta = path.metadata().ok().filter(|m| is && m.is_file())?;
    Some(Pack { name: path.file_stem()?.to_string_lossy().into_owned(), path: path.into(), size: meta.len() })
}
/// The packs at a path: the file itself, or the .basalt files in the folder and in the folders right inside it.
pub fn packs_at(at: &Path) -> Vec<Pack> {
    if at.is_file() {
        return pack(at).into_iter().collect();
    }
    let inside = |dir: &Path| -> Vec<PathBuf> {
        std::fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.path()).collect()
    };
    let mut out: Vec<Pack> = vec![];
    for p in inside(at) {
        if p.is_dir() {
            out.extend(inside(&p).iter().filter_map(|p| pack(p)));
        } else {
            out.extend(pack(&p));
        }
    }
    out.sort_by(|a, b| a.name.cmp(&b.name));
    out.dedup_by(|a, b| a.name == b.name);
    out
}
/// The packs Settings points at.
pub fn packs() -> Vec<Pack> {
    let at = read_settings().ai.basalt_packs.clone();
    if at.is_empty() { vec![] } else { packs_at(Path::new(&at)) }
}
pub fn pack_names() -> Vec<String> {
    packs().into_iter().map(|p| p.name).collect()
}
/// One model under either of its names: a Basalt started by hand reports the name stored in the pack
/// ("Mistral-5-Nano-Preview MXFP4"), one started from here the file's ("Mistral-5-Nano-Preview-MXFP4").
pub fn same_pack(a: &str, b: &str) -> bool {
    let bare = |s: &str| s.chars().filter(|c| c.is_alphanumeric()).collect::<String>().to_lowercase();
    bare(a) == bare(b)
}
pub fn find_pack(name: &str) -> Option<Pack> {
    packs().into_iter().find(|p| same_pack(&p.name, name))
}
/// The pack to start when none is named: the one run last, else the first.
pub fn last_pack() -> Option<Pack> {
    let last = read_settings().ai.basalt_last.clone();
    find_pack(&last).or_else(|| packs().into_iter().next())
}
