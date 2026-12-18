// Where the height map's tiles come from and go: Mapterhorn's list of files (kept for when there's no internet), the
// file that holds a tile, and a tile kept in the map data folder.
use super::fetch::client;
use super::pmtiles::RemoteArchive;
use crate::base::*;
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::path::{Path, PathBuf};

/// The highest zoom any of Mapterhorn's files reaches.
pub const MAX_ZOOM: u32 = 18;

#[derive(Clone, Debug)]
pub struct Item {
    pub url: String,
    pub min_zoom: f64,
    pub max_zoom: f64,
}
pub struct List {
    at: i64,
    by_name: HashMap<String, Rc<Item>>,
    planet: Option<Rc<Item>>,
}
thread_local! {
    static LIST: RefCell<Option<Rc<List>>> = const { RefCell::new(None) };
    static ARCHIVES: RefCell<HashMap<String, Rc<RemoteArchive>>> = RefCell::default();
    /// What was kept since the server started (tiles, bytes; added to the count kept in maps.json by state.rs).
    pub static KEPT_LATELY: Cell<(i64, i64)> = const { Cell::new((0, 0)) };
}
// (A test points it at a server of its own.)
fn list_url() -> Option<String> {
    std::env::var("MAPS_TERRAIN_LIST").ok().filter(|s| !s.is_empty())
}
fn list_file(folder: &str) -> PathBuf {
    Path::new(folder).join("terrain").join("download_urls.json")
}

/// Mapterhorn's list of files: asked once a day, kept in the folder for when there's no internet.
pub async fn files(folder: &str) -> Res<Rc<List>> {
    if let Some(l) = LIST.with_borrow(|l| l.clone()).filter(|l| js::now() - l.at < 86_400_000) {
        return Ok(l);
    }
    let test = list_url();
    let url = test.clone().unwrap_or_else(|| "https://download.mapterhorn.com/download_urls.json".into());
    let mut data: Option<Value> = None;
    let mut fresh = false;
    let asked = async {
        let r = client().get(&url).timeout(std::time::Duration::from_secs(20)).send().await.ok()?;
        if !r.status().is_success() {
            return None;
        }
        r.json::<Value>().await.ok()
    };
    if let Some(mut got) = asked.await.filter(|g| g.get("items").is_some_and(Value::is_array)) {
        // (Only files of the web's: a list that named an address of this computer or this network isn't Mapterhorn's.)
        let items: Vec<Value> = got["items"]
            .as_array()
            .map(|a| {
                a.iter()
                    .filter(|i| {
                        i.get("name").is_some_and(Value::is_string)
                            && (test.is_some()
                                || re!(r"^https://([\w-]+\.)*mapterhorn\.com/").is_match(&js::text(&i["url"])))
                    })
                    .cloned()
                    .collect()
            })
            .unwrap_or_default();
        got["items"] = Value::Array(items);
        let f = list_file(folder);
        if std::fs::create_dir_all(f.parent().unwrap_or(Path::new("."))).is_ok()
            && std::fs::write(&f, js::json(&got)).is_ok()
        {
            fresh = true;
        }
        data = Some(got);
    }
    if data.is_none() {
        data = std::fs::read(list_file(folder)).ok().and_then(|b| serde_json::from_slice(&b).ok());
    }
    let Some(data) = data else {
        bail!("Mapterhorn can't be reached, and its list of files isn't kept here yet.");
    };
    let mut by_name = HashMap::new();
    for i in data["items"].as_array().into_iter().flatten() {
        let name = js::text(&i["name"]);
        let name = name.strip_suffix(".pmtiles").unwrap_or(&name).to_string();
        let item = Item {
            url: js::text(&i["url"]),
            min_zoom: js::number(&i["min_zoom"]),
            max_zoom: js::number(&i["max_zoom"]),
        };
        by_name.insert(name, Rc::new(item));
    }
    let planet = by_name.get("planet").cloned();
    // (Try again in a minute when only the kept list could be read.)
    let at = if fresh { js::now() } else { js::now() - 86_340_000 };
    let l = Rc::new(List { at, by_name, planet });
    LIST.set(Some(l.clone()));
    Ok(l)
}

/// The file of Mapterhorn's that holds tile z/x/y: the planet's up to its zoom, else the region's it lies in.
pub fn file_for(l: &List, z: u32, x: i64, y: i64) -> Option<Rc<Item>> {
    let zf = z as f64;
    if let Some(p) = l.planet.as_ref().filter(|p| zf >= p.min_zoom && zf <= p.max_zoom) {
        return Some(p.clone());
    }
    for zr in 0..=z {
        let it = l.by_name.get(&format!("{zr}-{}-{}", x >> (z - zr), y >> (z - zr)));
        if let Some(it) = it.filter(|it| zf >= it.min_zoom && zf <= it.max_zoom) {
            return Some(it.clone());
        }
    }
    None
}
pub fn archive(url: &str) -> Rc<RemoteArchive> {
    ARCHIVES.with_borrow_mut(|a| a.entry(url.to_string()).or_insert_with(|| RemoteArchive::new(url)).clone())
}

pub fn tile_path(folder: &str, z: u32, x: i64, y: i64) -> PathBuf {
    Path::new(folder).join("terrain").join("tiles").join(z.to_string()).join(x.to_string()).join(format!("{y}.webp"))
}
pub fn none_path(p: &Path) -> PathBuf {
    p.with_extension("none")
}

pub fn keep(file: &Path, bytes: Option<&[u8]>) -> Res {
    if let Some(b) = bytes {
        let (t, n) = KEPT_LATELY.get();
        KEPT_LATELY.set((t + 1, n + b.len() as i64));
    }
    if let Some(d) = file.parent() {
        std::fs::create_dir_all(d)?;
    }
    let to = if bytes.is_some() { file.to_path_buf() } else { none_path(file) };
    let mut tmp = to.clone().into_os_string();
    tmp.push(format!(".{}.tmp", std::process::id()));
    std::fs::write(&tmp, bytes.unwrap_or_default())?;
    std::fs::rename(&tmp, &to)?;
    Ok(())
}
