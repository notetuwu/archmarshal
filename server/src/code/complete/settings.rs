// What the person chose for suggestions (kept in data/code/suggest.json), the sizes a suggestion may have, and the
// limits.
use crate::base::*;
use serde::{Deserialize, Serialize};
use std::cell::RefCell;
use std::path::PathBuf;

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Size {
    Line,
    #[default]
    Lines,
    Block,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Suggest {
    pub on: bool,
    pub model: String,
    /// How long after the last key a suggestion is asked for (ms).
    pub delay: i64,
    pub size: Size,
    /// A suggestion may start (or load) the model when it isn't running; else none comes until it is.
    pub wake: bool,
}
impl Default for Suggest {
    fn default() -> Self {
        Suggest { on: false, model: String::new(), delay: 400, size: Size::Lines, wake: false }
    }
}
pub struct Sized {
    pub tokens: i64,
    pub lines: usize,
    pub words: &'static str,
}
pub fn sized(s: Size) -> Sized {
    match s {
        Size::Line => Sized { tokens: 64, lines: 1, words: "Finish the line being written: one line at most." },
        Size::Lines => Sized {
            tokens: 160,
            lines: 6,
            words: "Finish the statement or the small block being written: a few lines at most.",
        },
        Size::Block => Sized {
            tokens: 420,
            lines: 24,
            words: "Finish the function or the block being written: about twenty lines at most.",
        },
    }
}
/// How much of the file goes along (characters before and after the cursor), and how long an answer may take.
pub const BEFORE: usize = 8000;
pub const AFTER: usize = 2000;
pub const PATIENCE: u64 = 25_000;
pub const MARK: &str = "<CURSOR>";

pub fn file() -> PathBuf {
    crate::store::data().join("code").join("suggest.json")
}

pub fn clean(s: &Value) -> Suggest {
    let delay = s.get("delay").map_or(f64::NAN, js::number);
    let model = s["model"].as_str().filter(|m| js::len(m) <= 300).unwrap_or("");
    let size = match s["size"].as_str() {
        Some("line") => Size::Line,
        Some("block") => Size::Block,
        _ => Size::Lines,
    };
    Suggest {
        on: s["on"] == Value::Bool(true),
        model: model.into(),
        // (Math.round: halves go up.)
        delay: if delay.is_finite() { (delay + 0.5).floor().clamp(100.0, 3000.0) as i64 } else { 400 },
        size,
        wake: s["wake"] == Value::Bool(true),
    }
}
thread_local! {
    static KEPT: RefCell<Option<Suggest>> = const { RefCell::new(None) };
}
pub fn read() -> Suggest {
    if let Some(k) = KEPT.with_borrow(Clone::clone) {
        return k;
    }
    let s = std::fs::read_to_string(file())
        .ok()
        .and_then(|t| serde_json::from_str::<Value>(&t).ok())
        .map_or_else(Suggest::default, |v| clean(&v));
    KEPT.set(Some(s.clone()));
    s
}
pub fn write(patch: &Value) -> Res<Suggest> {
    let mut all = match serde_json::to_value(read())? {
        Value::Object(m) => m,
        _ => Map::new(),
    };
    if let Value::Object(p) = patch {
        all.extend(p.clone());
    }
    let next = clean(&Value::Object(all));
    let f = file();
    if let Some(dir) = f.parent() {
        std::fs::create_dir_all(dir)?;
    }
    std::fs::write(&f, js::json2(&next))?;
    KEPT.set(Some(next.clone()));
    Ok(next)
}
