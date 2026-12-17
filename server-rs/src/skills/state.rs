// Where skills are kept (data/skills), which are switched off and which places they're got from, and the limits of one.
use crate::base::*;
use crate::store;
use std::path::PathBuf;

pub fn dir() -> PathBuf {
    store::data().join("skills")
}
fn state_file() -> PathBuf {
    dir().join("skills.json")
}
pub const DEFAULT_SOURCE: &str = "anthropics/skills";
/// Limits for one skill: an instruction folder is small; anything past these isn't one.
pub const MAX_FILES: usize = 250;
pub const MAX_BYTES: u64 = 20_000_000;
pub const MAX_FILE: u64 = 6_000_000;

#[derive(Clone, Debug, Default, serde::Serialize)]
pub struct State {
    pub sources: Vec<String>,
    pub off: Vec<String>,
}
fn strings(v: Option<&Value>) -> Vec<String> {
    v.and_then(Value::as_array)
        .map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect())
        .unwrap_or_default()
}
pub fn read_state() -> State {
    let s: Value = files::read_json(&state_file()).unwrap_or(Value::Null);
    let mut sources = vec![DEFAULT_SOURCE.to_string()];
    for x in strings(s.get("sources")) {
        if !x.is_empty() && parse_source(&x).is_some() && !sources.contains(&x) {
            sources.push(x);
        }
    }
    State { sources, off: strings(s.get("off")) }
}
pub fn write_state(s: &State) -> Res {
    std::fs::create_dir_all(dir())?;
    std::fs::write(state_file(), js::json2(s))?;
    Ok(())
}

/// "owner/repo", as typed or pasted as a GitHub address.
pub fn parse_source(text: &str) -> Option<(String, String)> {
    let t = re!(r"(?i)^https?://github\.com/").replace(js::trim(text), "");
    let t = re!(r"(?i)\.git$").replace(&t, "");
    let t = re!(r"/+$").replace(&t, "");
    let m = re!(r"^([\w.-]{1,60})/([\w.-]{1,100})(?:/tree/[^/]+)?$").captures(&t)?;
    Some((m[1].to_string(), m[2].to_string()))
}
