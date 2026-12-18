// Reading a downloaded pack: its package.json, and the snippet files it names (with their languages), checked against
// the limits. Nothing of it is run.
use super::common::{MAX_FILE, Snippets, bad, clean, mb};
use super::jsonc::parse_jsonc;
use super::registry::{MAX_ENTRY, MAX_PACK_FILES, MAX_PACK_SNIPPETS, MAX_SNIPPET_BYTES};
use super::zip::{unzip, zip_entries};
use crate::base::*;
use indexmap::{IndexMap, IndexSet};
use serde::Serialize;

#[derive(Clone, Debug, Serialize)]
pub struct PackFile {
    pub file: String,
    pub languages: Vec<String>,
    pub snippets: Snippets,
}

/// Older snippet files group their snippets under a scope (".source.go": {…}), as VS Code still reads them: the
/// groups are opened up.
pub fn flatten(raw: Value) -> Value {
    let Value::Object(raw) = raw else { return raw };
    let mut out = Map::new();
    for (k, v) in raw {
        let group = v.as_object().is_some_and(|o| {
            !o.contains_key("body") && o.values().any(|x| x.as_object().is_some_and(|x| x.contains_key("body")))
        });
        match v {
            Value::Object(o) if group => {
                for (n, x) in o {
                    out.entry(n).or_insert(x);
                }
            }
            v => {
                out.insert(k, v);
            }
        }
    }
    Value::Object(out)
}

/// path.posix.normalize of "extension/" + the path a package names.
fn normal(p: &str) -> String {
    let joined = format!("extension/{}", p.replace('\\', "/"));
    let mut parts: Vec<&str> = vec![];
    for s in joined.split('/') {
        match s {
            "" | "." => {}
            ".." if parts.last().is_some_and(|l| *l != "..") => _ = parts.pop(),
            s => parts.push(s),
        }
    }
    let mut out = parts.join("/");
    if joined.ends_with('/') && !out.is_empty() {
        out.push('/');
    }
    if out.is_empty() { ".".into() } else { out }
}

/// The snippet files of a .vsix, and how many snippets each has that can be typed.
pub fn read_pack(vsix: &[u8]) -> Res<(Vec<PackFile>, Vec<usize>, usize)> {
    let entries = zip_entries(vsix)?;
    let Some(manifest) = entries.get("extension/package.json") else {
        return Err(bad(400, "The extension has no package.json, so what's in it can't be told."));
    };
    let bytes = unzip(vsix, manifest, MAX_FILE)?;
    let pkg = parse_jsonc(&String::from_utf8_lossy(&bytes))
        .map_err(|_| bad(400, "The extension's package.json can't be read."))?;
    let contributed = pkg["contributes"]["snippets"].as_array().map(Vec::as_slice).unwrap_or_default();
    // The files it names, each with the languages it's for (one file may be named for several).
    let mut by_file: IndexMap<String, IndexSet<String>> = IndexMap::new();
    for c in contributed {
        let Some(p) = c["path"].as_str() else { continue };
        let rel = normal(p);
        if !rel.starts_with("extension/") || rel.contains("..") {
            continue;
        }
        let langs = by_file.entry(rel).or_default();
        let list = match &c["language"] {
            Value::Array(a) => a.iter().collect(),
            l => vec![l],
        };
        for l in list.into_iter().filter_map(Value::as_str) {
            if re!(r"^[\w.+-]{1,60}$").is_match(l) {
                langs.insert(l.to_lowercase());
            }
        }
    }
    let (mut files, mut counts) = (vec![], vec![]);
    let (mut bytes, mut total) = (0u64, 0usize);
    for (rel, langs) in by_file.into_iter().take(MAX_PACK_FILES) {
        let Some(e) = entries.get(&rel) else { continue };
        let text = unzip(vsix, e, MAX_ENTRY)?;
        bytes += text.len() as u64;
        if bytes > MAX_SNIPPET_BYTES {
            let more = mb(MAX_SNIPPET_BYTES);
            return Err(bad(413, format!("Its snippet files come to more than {more}: too much for a snippet pack.")));
        }
        // (A file that isn't snippets as VS Code reads them is left out.)
        let Ok(snippets) = parse_jsonc(&String::from_utf8_lossy(&text)).and_then(|v| clean(&flatten(v), false)) else {
            continue;
        };
        let n = snippets.values().filter(|s| typed(&s["prefix"])).count();
        if n == 0 {
            continue;
        }
        total += n;
        if total > MAX_PACK_SNIPPETS {
            let m = MAX_PACK_SNIPPETS;
            return Err(bad(413, format!("It has more than {m} snippets: too many to offer as you type.")));
        }
        let file = rel["extension/".len()..].to_string();
        files.push(PackFile { file, languages: langs.into_iter().collect(), snippets });
        counts.push(n);
    }
    Ok((files, counts, total))
}
/// A prefix that can be typed: a text that isn't empty, or a list that isn't.
pub fn typed(prefix: &Value) -> bool {
    match prefix {
        Value::Array(a) => !a.is_empty(),
        v => js::truthy(v),
    }
}
