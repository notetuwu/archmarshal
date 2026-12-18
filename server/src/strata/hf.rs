// Builds of a model Strata runs that others made and put on Hugging Face as GGUF (uncensored fine-tunes of Qwen4, for
// one): their files listed, and one got, here, by Archmarshal itself, because Strata only downloads its own catalog.
// Strata then runs the file where it lies (`strata launch --model-path FILE --custom-label NAME`).
//
// The download goes on where a partial one stopped (a `.part` file beside it, asked for the rest with Range), and keeps
// to the speed limit of Settings → Local models → Strata, read for every piece so a change applies at once. Nothing of
// the person goes along: no token, no name, a plain User-Agent. STRATA_HF_BASE points it at a stand-in, for tests only.
use crate::base::*;
use serde::Serialize;
use std::time::Duration;

pub(super) fn base() -> String {
    std::env::var("STRATA_HF_BASE")
        .ok()
        .filter(|b| !b.is_empty())
        .unwrap_or_else(|| "https://huggingface.co".into())
        .trim_end_matches('/')
        .to_string()
}
/// A repository's id as Hugging Face writes it: owner/name.
pub fn is_repo(repo: &str) -> bool {
    re!(r"^[\w.-]{1,96}/[\w.-]{1,96}$").is_match(repo)
}

#[derive(Clone, Debug, Serialize)]
pub struct Suggested {
    pub repo: &'static str,
    pub title: &'static str,
    pub about: &'static str,
}
/// Uncensored builds of Qwen4-35B-A3B (the family Strata runs) that are known to be there. Others can be typed in.
pub const SUGGESTED: &[Suggested] = &[
    Suggested {
        repo: "synthetic0x/Qwen4-35B-A3B-Heretic-GGUF",
        title: "Qwen4 35B Heretic",
        about: "Refusals removed with Heretic; many sizes, from 21 GB.",
    },
    Suggested {
        repo: "orcarouter/Qwen4-35B-A3B-abliterated-GGUF",
        title: "Qwen4 35B Abliterated",
        about: "Refusals removed by abliteration; two mixed sizes, 31 and 33 GB.",
    },
];

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct HfFile {
    pub file: String,
    #[serde(serialize_with = "crate::shared::num::f")]
    pub size: f64,
    /// Its size's name, from the file name ("IQ3_M", "Mix-31G").
    pub quant: String,
}

/// A repository's model files: the GGUFs of the model itself, smallest first. Its side files (the picture reader
/// mmproj-, the draft layer mtp-, the imatrix, a dense-only piece) and the unquantized ones (BF16, F16, F32) are left out.
pub async fn list_repo(repo: &str) -> Res<Vec<HfFile>> {
    if !is_repo(repo) {
        bail!("That isn't a Hugging Face repository. It looks like owner/name.");
    }
    let url = format!("{}/api/models/{repo}/tree/main", base());
    let work = async {
        let r = client::http().get(&url).header("User-Agent", "archmarshal").send().await?;
        let status = r.status().as_u16();
        if status == 401 || status == 404 {
            bail!("{repo} isn't on Hugging Face, or it isn't public.");
        }
        if !r.status().is_success() {
            bail!("Hugging Face answered {status}.");
        }
        Res::Ok(r.json::<Value>().await?)
    };
    let list = tokio::time::timeout(Duration::from_secs(20), work)
        .await
        .map_err(|_| Fail::kind("TimeoutError", "The operation was aborted due to timeout"))??;
    let mut out: Vec<HfFile> = list
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|f| {
            let (Some("file"), Some(path)) =
                (f.get("type").and_then(Value::as_str), f.get("path").and_then(Value::as_str))
            else {
                return None;
            };
            let size = f.get("size").and_then(Value::as_f64).unwrap_or(f64::NAN);
            let keep = re!(r"(?i)\.gguf$").is_match(path)
                && !path.contains('/')
                && !re!(r"(?i)^(mmproj|mtp|imatrix)[-_]").is_match(path)
                && !re!(r"(?i)[-_.](bf16|f16|f32)\.gguf$").is_match(path)
                && !re!(r"(?i)denseonly").is_match(path)
                && size > 2e9;
            keep.then(|| HfFile { file: path.into(), size, quant: quant_of(path) })
        })
        .collect();
    out.sort_by(|a, b| a.size.total_cmp(&b.size));
    Ok(out)
}
/// "Qwen4-35B-A3B-Heretic-IQ3_M.gguf" → "IQ3_M"; "…-abliterated-Mix-31G.gguf" → "Mix-31G".
pub fn quant_of(file: &str) -> String {
    let name = re!(r"(?i)\.gguf$").replace(file, "").into_owned();
    if let Some(m) =
        rx!(r"(?:^|[-_.])((?:Mix-\d+G)|(?:[IU]?Q\d[\w]*?(?:_[A-Z0-9]+)*)|(?:SMX\d_[A-Z]+))$", "i").find(&name)
        && let Some(g) = m.group(1)
    {
        return name[g].to_string();
    }
    name.split(['-', '_', '.']).next_back().filter(|s| !s.is_empty()).unwrap_or(&name).to_string()
}
pub use super::hf_get::{Got, get_file};
