// Builds of a model that others made, got from Hugging Face (hf.rs) and kept in Archmarshal's data folder; and what
// to launch for any installed model's id.
use super::catalog::{FAMILY_TAGS, catalog};
use crate::base::*;
use crate::store::data;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

// ---- Builds others made (uncensored ones, say), got from Hugging Face (hf.rs) -------------------------------------------
/// A build of a model Strata runs that isn't in its catalog: its file here, and where it came from. Started with
/// `--model-path` every time, so it doesn't matter how Strata itself lists it. Kept in Archmarshal's data folder.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Custom {
    pub label: String,
    pub repo: String,
    pub file: String,
    pub path: String,
    pub size: i64,
}
fn custom_file() -> PathBuf {
    data().join("strata-custom.json")
}
pub fn customs() -> Vec<Custom> {
    match files::read_json::<Value>(&custom_file()) {
        Some(Value::Array(l)) => l.into_iter().filter_map(|c| serde_json::from_value(c).ok()).collect(),
        _ => vec![],
    }
}
pub fn save_customs(l: &[Custom]) -> Res {
    let mut out = vec![];
    let mut s = serde_json::Serializer::with_formatter(&mut out, serde_json::ser::PrettyFormatter::with_indent(b" "));
    l.serialize(&mut s)?;
    std::fs::write(custom_file(), out)?;
    Ok(())
}
pub fn custom_of(id: &str) -> Option<Custom> {
    let id = id.to_lowercase();
    customs().into_iter().find(|c| c.label.to_lowercase() == id)
}
/// The name a build goes by: its repository's model name and its size ("qwen4-35b-a3b-heretic-iq3_m").
pub fn custom_label(repo: &str, quant: &str) -> String {
    let name = repo.split('/').nth(1).unwrap_or("undefined");
    let name = re!(r"(?i)-gguf$").replace(name, "");
    let all = format!("{name}-{quant}").to_lowercase();
    js::cut(&re!(r"[^\w.-]+").replace_all(&all, "-"), 60).to_string()
}

/// What to launch for an installed model's id: the catalog's family and size; without the catalog, the id taken
/// apart by its family's tag (a size can have dashes of its own, "ud-q4_k_xl", so not just the id's last part).
#[derive(Clone, Debug, Default)]
pub struct Spec {
    pub family: String,
    pub model: String,
}
pub async fn spec_of(id: &str) -> Spec {
    if let Some(own) = custom_of(id) {
        return Spec { family: String::new(), model: own.label };
    }
    let low = id.to_lowercase();
    if let Some(m) = catalog().await.models.iter().find(|x| x.id.to_lowercase() == low) {
        return Spec { family: m.family.clone(), model: m.model.clone() };
    }
    match FAMILY_TAGS.iter().find(|(tag, _)| low.starts_with(tag)) {
        Some((tag, family)) => Spec { family: (*family).into(), model: js::from(id, js::len(tag) as isize).into() },
        None => Spec { family: "qwen".into(), model: id.into() },
    }
}
