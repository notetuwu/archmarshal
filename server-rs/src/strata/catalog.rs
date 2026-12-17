// The models Strata offers this computer: its own catalog, read from its Terminal's Python (or a few known builds).
use super::cli::{json_of, strata_bin};
use super::serving::text_or;
use super::state::{CACHE, Catalog};
use crate::base::proc::{self, Opts};
use crate::base::*;
use crate::shared::update::compare_versions;
use serde::Serialize;
use std::path::{Path, PathBuf};

// ---- The models Strata offers ---------------------------------------------------------------------------------------------

/// One model of Strata's catalog. `size_gb`: what is still to download for it (all of it while none is here). `fit`:
/// Strata's own word for this computer ("fits", "tight", "slower", "disk"…).
#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogModel {
    pub family: String,
    pub family_title: String,
    pub model: String,
    pub id: String,
    pub about: String,
    #[serde(serialize_with = "crate::shared::num::f")]
    pub size_gb: f64,
    pub fit: String,
    pub fit_words: String,
    pub installed: bool,
    pub recommended: bool,
    pub experimental: bool,
}

/// Strata's command has no way to print its catalog, but the Terminal is a Python program that ships its own Python:
/// the list its `strata launch` screens show is asked of that (strata_cli/launch/catalog.py), sized up for this
/// computer. This reaches into Strata, so a newer Strata may break it; then the three Qwen4 builds below are offered
/// and anything else is got by typing its name.
const CATALOG_PY: &str = "import sys, json
sys.path.insert(0, '.')
from strata_cli.launch.catalog import Catalog
keys = ('family', 'family_title', 'model', 'id', 'about', 'download_gb', 'verdict', 'words', 'installed', 'recommended', 'offered', 'experimental', 'custom')
print(json.dumps([{k: getattr(r, k, None) for k in keys} for r in Catalog().rows()]))";

/// `strata update` puts a newer Terminal beside the installed one (components/control), and the command hands over to
/// it (strata_cli/handover.py): its catalog is the one to read then.
fn newer_control(root: PathBuf) -> PathBuf {
    if root.as_os_str().is_empty() {
        return root;
    }
    let newer = || -> Option<PathBuf> {
        let own = if cfg!(windows) {
            PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap_or_default()).join("Strata")
        } else {
            files::home().join(".local").join("share").join("strata")
        };
        let base = std::env::var_os("STRATA_COMPONENTS_DIR")
            .filter(|v| !v.is_empty())
            .map_or_else(|| own.join("components"), PathBuf::from)
            .join("control");
        let active = std::fs::read_to_string(base.join("active.json")).ok()?;
        let active: Value = serde_json::from_str(active.strip_prefix('\u{FEFF}').unwrap_or(&active)).ok()?;
        let named = js::text(active.get("folder").unwrap_or(&Value::String("undefined".into())));
        let folder = base.join(Path::new(&named).file_name()?);
        let version = |d: &Path| std::fs::read_to_string(d.join("VERSION")).map(|v| v.trim().to_string());
        let (theirs, mine) = (version(&folder).ok()?, version(&root).ok()?);
        (compare_versions(&theirs, &mine) > 0.0 && folder.join("strata.py").exists()).then_some(folder)
    };
    newer().unwrap_or(root)
}
fn fallback() -> Vec<CatalogModel> {
    [
        ("Compact", 34.5, "the smallest build: for a 12 to 16 GB graphics card"),
        ("Balanced", 45.7, "the middle build: for a 24 GB graphics card"),
        ("Ultra", 50.7, "the best quality: for a card of 32 GB or more"),
    ]
    .into_iter()
    .map(|(model, size_gb, about)| CatalogModel {
        family: "qwen4-35b-a3b".into(),
        family_title: "Qwen Qwen4-35B-A3B".into(),
        model: model.into(),
        id: format!("qwen4-35b-a3b-{}", model.to_lowercase()),
        about: about.into(),
        size_gb,
        ..CatalogModel::default()
    })
    .collect()
}

/// The catalog (asked at most every 10 minutes, and again after a model was got). `whole`: it is Strata's own list.
pub async fn catalog() -> Rc<Catalog> {
    if let Some(c) = CACHE.with_borrow(|c| c.catalog.clone())
        && js::now() - c.at < 10 * 60_000
    {
        return c;
    }
    // The Terminal's own folder: one up from where the command really is. (On Linux and macOS the command on the PATH,
    // ~/.local/bin/strata, is a link into that folder: followed first, or the folder would be taken for ~/.local.)
    let root = strata_bin()
        .and_then(|b| std::fs::canonicalize(b).ok())
        .map(|r| PathBuf::from(files::text(&r).trim_start_matches(r"\\?\")))
        .and_then(|r| r.parent().and_then(Path::parent).map(Path::to_path_buf))
        .unwrap_or_default();
    let root = newer_control(root);
    let python = [
        root.join("python").join("python.exe"),
        root.join("python").join("bin").join("python3"),
        root.join("python").join("bin").join("python"),
    ]
    .into_iter()
    .find(|p| !root.as_os_str().is_empty() && p.is_file());
    let mut rows = vec![];
    if let Some(python) = python {
        let o = Opts {
            cwd: Some(root.clone()),
            env: vec![("PYTHONUTF8".into(), "1".into()), ("PYTHONNOUSERSITE".into(), "1".into())],
            timeout: 60_000,
            ..Opts::default()
        };
        if let Ok(r) = proc::run(&python, &["-I", "-c", CATALOG_PY], o).await
            && let Some(Value::Array(a)) = json_of(&r.out())
        {
            rows = a;
        }
    }
    let t = |v: Option<&Value>| text_or(v, "");
    let models: Vec<CatalogModel> = rows
        .iter()
        .filter(|r| {
            ["family", "model", "id"].iter().all(|k| r.get(k).is_some_and(js::truthy))
                && r.get("offered") != Some(&Value::Bool(false))
                && !r.get("custom").is_some_and(js::truthy)
        })
        .map(|r| CatalogModel {
            family: js::text(&r["family"]),
            family_title: text_or(r.get("family_title"), &js::text(&r["family"])),
            model: js::text(&r["model"]),
            id: js::text(&r["id"]),
            about: js::cut(&t(r.get("about")), 400).to_string(),
            size_gb: Some(js::number(r.get("download_gb").unwrap_or(&Value::Null)))
                .filter(|n| !n.is_nan())
                .unwrap_or(0.0),
            fit: t(r.get("verdict")),
            fit_words: t(r.get("words")),
            installed: r.get("installed") == Some(&Value::Bool(true)),
            recommended: r.get("recommended") == Some(&Value::Bool(true)),
            experimental: r.get("experimental") == Some(&Value::Bool(true)),
        })
        .collect();
    let whole = !models.is_empty();
    let c = Rc::new(Catalog { at: js::now(), models: if whole { models } else { fallback() }, whole });
    CACHE.with_borrow_mut(|k| k.catalog = Some(c.clone()));
    c
}
/// How Strata names its installed models: the family's tag, then the size ("qwen4-35b-a3b-ud-q4_k_xl"). The first
/// family, Qwen3.8-Flash-Next, has no tag ("q2_0"). For when the catalog can't be read.
pub const FAMILY_TAGS: &[(&str, &str)] = &[
    ("qwen4-35b-a3b-", "qwen4-35b-a3b"),
    ("inkling-2-mini-", "inkling-2-mini"),
    ("ling-3.2-air-", "ling-3.2-air"),
    ("hy4-flash-", "hy4-flash"),
    ("ornith-1.5-35b-a3b-", "ornith"),
    ("qwen36-", "qwen36"),
    ("unsloth-", "unsloth"),
    ("swift-", "swift"),
    ("coder-", "coder"),
    ("gyro-", "gyro"),
    ("nvfp4-", "nvfp4"),
];
