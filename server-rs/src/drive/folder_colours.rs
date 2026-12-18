// The colours folders wear — their icon in Drive — kept in data/drive-folder-colours.json as { "<drive>|<rel>":
// "#rrggbb" }. One colour per drive and path inside it; a folder with no entry wears its own colour. The path is checked
// by the caller (routes/, through safe.rs) and the colour is a hex string, so nothing here can name a path outside its
// drive or keep a colour that isn't one.
use super::notes::{key, read_all, write};
use crate::base::*;
use indexmap::IndexMap;

const COLOURS: &str = "drive-folder-colours.json";
/// Every folder colour of one drive: { rel: colour }, for the folder's own paths inside it.
pub fn folder_colours(drive: &str) -> IndexMap<String, String> {
    let mut out = IndexMap::new();
    for (k, v) in read_all(COLOURS) {
        if let Some(at) = k.find('|').filter(|at| *at > 0 && &k[..*at] == drive) {
            out.insert(k[at + 1..].to_string(), js::text(&v));
        }
    }
    out
}
/// The same as the file has them (a colour is kept as it was written).
pub fn folder_colours_json(drive: &str) -> Map<String, Value> {
    let mut out = Map::new();
    for (k, v) in read_all(COLOURS) {
        if let Some(at) = k.find('|').filter(|at| *at > 0 && &k[..*at] == drive) {
            out.insert(k[at + 1..].to_string(), v);
        }
    }
    out
}
/// One folder's colour, or None when it wears none.
pub fn folder_colour(drive: &str, rel: &str) -> Value {
    match read_all(COLOURS).get(&key(drive, rel)) {
        Some(v) if js::truthy(v) => v.clone(),
        _ => Value::Null,
    }
}
/// Gives a folder its colour (a hex string, checked by the caller).
pub fn set_folder_colour(drive: &str, rel: &str, color: &str) -> Res {
    let mut all = read_all(COLOURS);
    all.insert(key(drive, rel), json!(color));
    write(COLOURS, &all)
}
/// Takes a folder's colour away: it wears its own again.
pub fn clear_folder_colour(drive: &str, rel: &str) -> Res {
    let mut all = read_all(COLOURS);
    all.shift_remove(&key(drive, rel));
    write(COLOURS, &all)
}
