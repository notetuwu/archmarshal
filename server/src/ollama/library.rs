// The library on ollama.com (it has no API for this, so its pages are read): a search's models, a model's tags.
use super::common::UA;
use crate::base::*;
use serde::{Deserialize, Serialize};
use std::cell::RefCell;
use std::collections::HashMap;
use std::path::PathBuf;
use std::time::Duration;

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryModel {
    pub name: String,
    pub description: String,
    pub caps: Vec<String>,
    pub sizes: Vec<String>,
    pub downloads: i64,
    pub context: String,
    pub updated: String,
    pub cloud_only: bool,
}
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryTag {
    pub name: String,
    #[serde(serialize_with = "crate::shared::num::f")]
    pub size_gb: f64,
    pub context: String,
    pub inputs: String,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct KeptTags {
    pub at: i64,
    pub tags: Vec<LibraryTag>,
}
pub fn tag_file() -> PathBuf {
    crate::store::data().join("cache").join("ollama-tags.json")
}
thread_local! {
    pub static TAG_CACHE: RefCell<Option<indexmap::IndexMap<String, KeptTags>>> = const { RefCell::new(None) };
    pub static SEARCH_CACHE: RefCell<HashMap<String, (i64, Rc<Vec<LibraryModel>>)>> = RefCell::default();
}
/// The tags kept (read from their file the first time).
pub fn tags_kept<T>(f: impl FnOnce(&mut indexmap::IndexMap<String, KeptTags>) -> T) -> T {
    TAG_CACHE.with_borrow_mut(|c| f(c.get_or_insert_with(|| files::read_json(&tag_file()).unwrap_or_default())))
}

pub async fn page(p: &str) -> Res<String> {
    let r = client::http().get(format!("https://ollama.com{p}")).header("User-Agent", UA).header("Accept", "text/html");
    let res = r.timeout(Duration::from_secs(12)).send().await.map_err(crate::ai::fetch_err)?;
    if !res.status().is_success() {
        bail!("ollama.com: HTTP {}", res.status().as_u16());
    }
    Ok(res.text().await.map_err(crate::ai::fetch_err)?)
}
fn text(html: &str) -> String {
    let s = re!(r"<[^>]+>").replace_all(html, "");
    let s = s.replace("&amp;", "&").replace("&#39;", "'").replace("&quot;", "\"");
    js::one_line(&s)
}
fn badge(html: &str, colour: &str) -> Vec<String> {
    let Ok(r) = re::try_build(&format!(r#"<span\s+class="[^"]*{colour}[^"]*">([^<]+)</span>"#)) else { return vec![] };
    r.captures_iter(html).map(|m| js::trim(&m[1]).to_string()).collect()
}

pub fn parse_search(html: &str) -> Vec<LibraryModel> {
    re!(r"<li\b")
        .split(html)
        .skip(1)
        .filter_map(|li| {
            let name = re!(r#"<a href="/library/([^"]+)""#).captures(li)?[1].to_string();
            let caps = badge(li, "text-indigo-600");
            let sizes = badge(li, "text-blue-600");
            let cloud = badge(li, "text-cyan-500").iter().any(|b| b == "cloud");
            let one = |r: &regex::Regex| r.captures(li).map(|c| c[1].to_string()).unwrap_or_default();
            let downloads = one(re!(r#"title="([\d,]+) downloads""#)).replace(',', "");
            Some(LibraryModel {
                name: js::decode(&name).unwrap_or(name),
                description: text(&one(re!(r#"(?s)<p class="[^"]*line-clamp[^"]*">(.*?)</p>"#))),
                downloads: downloads.parse().unwrap_or(0),
                context: text(&one(re!(
                    r#"(?s)title="Context window"[^>]*>(?:<svg.*?</svg>)?\s*<span[^>]*>([^<]*)</span>"#
                ))),
                updated: one(re!(r#"title="Updated ([^"]+)""#)),
                cloud_only: cloud && sizes.is_empty(),
                caps,
                sizes,
            })
        })
        .collect()
}

fn to_gb(n: &str, unit: &str) -> f64 {
    let n: f64 = n.parse().unwrap_or(f64::NAN);
    n * match unit {
        "MB" => 1.0 / 1024.0,
        "TB" => 1024.0,
        _ => 1.0,
    }
}
const MLX: bool = cfg!(all(target_os = "macos", target_arch = "aarch64"));
/// A tag's download size. A range ("19GB - 25GB") is the Mac build and the one Windows and Linux download: this
/// computer's.
fn tag_size(info: &str) -> Option<f64> {
    if let Some(r) = re!(r"([\d.]+)\s*(GB|MB|TB)?\s*[-–]\s*([\d.]+)\s*(GB|MB|TB)\b").captures(info) {
        let a = to_gb(&r[1], r.get(2).map_or(&r[4], |m| m.as_str()));
        let b = to_gb(&r[3], &r[4]);
        return Some(if MLX { a.min(b) } else { a.max(b) });
    }
    re!(r"([\d.]+)\s*(GB|MB|TB)\b").captures(info).map(|c| to_gb(&c[1], &c[2]))
}
pub fn parse_tags(html: &str, model: &str) -> Vec<LibraryTag> {
    let mut out: indexmap::IndexMap<String, LibraryTag> = indexmap::IndexMap::new();
    let pattern = format!(r#"(?s)href="/library/({}:[^"]+)"[^>]*>(.*?)</a>"#, re::escape(model));
    let Ok(r) = re::try_build(&pattern) else { return vec![] };
    for m in r.captures_iter(html) {
        let info = text(&m[2]);
        let Some(gb) = tag_size(&info).filter(|g| !g.is_nan()) else { continue };
        if out.contains_key(&m[1]) {
            continue;
        }
        let one = |r: &regex::Regex| r.captures(&info).map(|c| c[1].to_string()).unwrap_or_default();
        out.insert(
            m[1].to_string(),
            LibraryTag {
                name: m[1].to_string(),
                size_gb: (gb * 10.0).round() / 10.0,
                context: one(re!(r"([\d.]+[KM]) context window")),
                inputs: one(re!(r"((?:Text|Image|Audio|Video)(?:, (?:Text|Image|Audio|Video))*) input")),
            },
        );
    }
    out.into_values().collect()
}
