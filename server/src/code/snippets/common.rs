// What the snippets' parts share: the shape of a snippet, the limits, the refusals with a status, and the checks and
// writing every part uses.
use crate::base::*;
use std::fs;
use std::path::{Path, PathBuf};

/// The person's own, in VS Code's format: a name → {prefix, body, description?, scope?} (prefix and body a string or
/// strings).
pub type Snippets = Map<String, Value>;

pub fn file() -> PathBuf {
    crate::store::data().join("snippets.json")
}
pub const MAX_FILE: u64 = 1024 * 1024;
pub const MAX_COUNT: usize = 2000;
pub const MAX_FOLDER_FILES: usize = 40;

/// A refusal, with the status to answer with.
pub fn bad(status: u16, message: impl Into<String>) -> Fail {
    Fail::new(message).status(status)
}

pub fn is_strings(v: &Value) -> bool {
    v.as_array().is_some_and(|a| a.iter().all(Value::is_string))
}
/// What of a snippets file is a snippet as we read them: the rest is left out.
pub fn clean(raw: &Value, strict: bool) -> Res<Snippets> {
    let Some(raw) = raw.as_object() else {
        return Err(bad(400, "Snippets are an object: a name for each, with its prefix and body."));
    };
    let mut out = Map::new();
    let mut n = 0;
    for (name, v) in raw {
        let text_or_strings = |x: &Value| x.is_string() || is_strings(x);
        let ok = v.is_object()
            && text_or_strings(&v["body"])
            && (text_or_strings(&v["prefix"]) || (!strict && v["prefix"].is_null()));
        if !ok {
            if strict {
                return Err(bad(
                    400,
                    format!(
                        "The snippet \"{}\" needs a prefix (what's typed) and a body (what's put in).",
                        js::cut(name, 60)
                    ),
                ));
            }
            continue;
        }
        n += 1;
        if n > MAX_COUNT {
            if strict {
                return Err(bad(400, format!("That's more than {MAX_COUNT} snippets.")));
            }
            break;
        }
        let mut s = Map::new();
        s.insert("prefix".into(), if v["prefix"].is_null() { json!("") } else { v["prefix"].clone() });
        s.insert("body".into(), v["body"].clone());
        if let Value::String(d) = &v["description"] {
            s.insert("description".into(), json!(d));
        }
        if let Value::String(sc) = &v["scope"]
            && !js::trim(sc).is_empty()
        {
            s.insert("scope".into(), json!(sc));
        }
        out.insert(name.clone(), Value::Object(s));
    }
    Ok(out)
}

/// Writes a file beside where it goes and moves it over, so a half-written file is never what's read.
pub fn write_json(file: &Path, data: &impl serde::Serialize, max: u64) -> Res {
    let text = js::json2(data) + "\n";
    if text.len() as u64 > max {
        return Err(bad(400, "That's too much to keep."));
    }
    if let Some(d) = file.parent() {
        fs::create_dir_all(d)?;
    }
    let mut tmp = file.as_os_str().to_owned();
    tmp.push(format!(".{}.tmp", std::process::id()));
    fs::write(&tmp, text)?;
    fs::rename(&tmp, file)?;
    Ok(())
}

/// An extension's id as Open VSX has it: its publisher's namespace and its name, with a dot between.
pub fn is_id(s: &str) -> bool {
    re!(r"^[\w\-+$~]{1,100}\.[\w\-+$~]{1,100}$").is_match(s)
}
/// "1.5 MB" (one decimal under 10 MB), rounded as toFixed does.
pub fn mb(n: u64) -> String {
    let (digits, scaled) = if n < 10 * 1024 * 1024 { (1, n as u128 * 10) } else { (0, n as u128) };
    let (whole, rest) = (scaled >> 20, scaled & ((1 << 20) - 1));
    let r = whole + u128::from(rest * 2 >= 1 << 20);
    if digits == 1 { format!("{}.{} MB", r / 10, r % 10) } else { format!("{r} MB") }
}
/// A number as JSON has it: whole ones without ".0".
pub fn number(n: f64) -> Value {
    if n.fract() == 0.0 && n.abs() < 9e15 { json!(n as i64) } else { json!(n) }
}
