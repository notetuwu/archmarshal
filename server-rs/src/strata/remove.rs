// Taking a model away entirely (POST /api/strata/remove): a build got from Hugging Face with its file, or an installed
// model with its run config, its settings and the files only it names. Strata's own `models remove` only un-lists a
// custom build and never touches files, so the rest is done here.
use super::cli::{same_name, strata};
use super::control::last_run;
use super::customs::{custom_of, customs, save_customs, spec_of};
use super::download::strata_data_dir;
use super::files::{config_paths, normalize, room_of};
use super::serving::{chats_at_work, installed_models, serving};
use super::state::{CACHE, Phase, forget_models, phase, stop_served};
use crate::base::reply::reply;
use crate::base::*;
use crate::store::write_settings;
use std::collections::HashSet;
use std::path::Path;

const BUSY: &str = "Strata is getting or starting a model. Wait for it, or cancel it, then take this one away.";
fn at_work(name: &str) -> String {
    format!(
        "{name} is the model answering one of your chats right now. Wait for the chat, or stop it, then take the model away."
    )
}
fn busy() -> bool {
    matches!(phase(), Some(Phase::Running | Phase::Paused))
}
/// Takes a file or folder away; its size, or None when it wasn't there.
fn take(f: &Path) -> Option<u64> {
    if !f.exists() {
        return None;
    }
    let size = room_of(f);
    let gone = if f.is_dir() { std::fs::remove_dir_all(f) } else { std::fs::remove_file(f) };
    gone.ok().map(|()| size)
}

pub async fn remove_model(body: &Value) -> Handled {
    let id = js::text(body.get("id").unwrap_or(&Value::Null));
    // A build got from Hugging Face: Strata un-lists it, and its file goes (it's Archmarshal's own download).
    if let Some(custom) = custom_of(&id) {
        if busy() {
            return reply(409, &json!({ "error": BUSY }));
        }
        if serving().await.iter().any(|n| same_name(n, &custom.label)) {
            if chats_at_work() {
                return reply(409, &json!({ "error": at_work(&custom.label) }));
            }
            stop_served(200_000).await;
        }
        strata(&["models", "remove", &custom.label], 30_000).await;
        let mut bytes = 0;
        for f in [custom.path.clone(), format!("{}.part", custom.path)] {
            let f = Path::new(&f);
            if f.exists()
                && let Ok(m) = std::fs::metadata(f)
                && std::fs::remove_file(f).is_ok()
            {
                bytes += m.len();
            }
        }
        let _ = save_customs(&customs().into_iter().filter(|c| c.label != custom.label).collect::<Vec<_>>());
        CACHE.with_borrow_mut(|c| c.installed = None);
        return reply(200, &json!({ "ok": true, "gone": 1, "bytes": bytes }));
    }
    let models = installed_models().await;
    let Some(known) = models.iter().find(|m| same_name(&m.id, &id)).cloned() else {
        return reply(404, &json!({ "error": "That model isn't installed in Strata." }));
    };
    if busy() {
        return reply(409, &json!({ "error": BUSY }));
    }
    let data = strata_data_dir().await;
    if data.is_empty() || known.dir.is_empty() {
        return reply(
            409,
            &json!({ "error": "Strata's folders couldn't be worked out, so its files can't be told apart from other models'. Nothing was removed." }),
        );
    }
    // What it serves now is stopped first: its files are open while it runs.
    if serving().await.iter().any(|n| same_name(n, &known.id)) {
        if chats_at_work() {
            return reply(409, &json!({ "error": at_work(&known.id) }));
        }
        let r = stop_served(200_000).await;
        if r.code != 0 {
            let said = js::from(js::trim(if r.err.is_empty() { &r.out } else { &r.err }), -300).to_string();
            let error =
                if said.is_empty() { "Strata couldn't stop the model, so it wasn't taken away.".into() } else { said };
            return reply(500, &json!({ "error": error }));
        }
    }
    let dir = Path::new(&known.dir);
    // (Unreadable: its files are found by its size's name alone.)
    let cfg: Option<Value> = files::read_json(&dir.join(format!("strata-{}.json", known.id)));
    // The files other installed models name stay: a config can point at a file another model uses too. (Windows file
    // names are told apart not by their letters: compared without them.)
    let key = |f: &str| normalize(f).to_lowercase();
    let mut kept = HashSet::new();
    for m in installed_models().await.iter() {
        if same_name(&m.id, &known.id) {
            continue;
        }
        // (Can't be read: nothing of it is kept.)
        if let Some(c) = files::read_json::<Value>(&Path::new(&m.dir).join(format!("strata-{}.json", m.id))) {
            kept.extend(config_paths(&c, &data).iter().map(|f| key(f)));
        }
    }
    let spec = spec_of(&known.id).await;
    let size = spec.model.to_lowercase();
    let mut doomed: Vec<String> = cfg
        .map(|c| config_paths(&c, &data))
        .unwrap_or_default()
        .into_iter()
        .filter(|f| !kept.contains(&key(f)))
        .collect();
    // Files of its size no config names (a download Strata laid out anew, say) go too: they are its own.
    let family_dir = Path::new(&data).join("models").join(&spec.family);
    if let Ok(names) = std::fs::read_dir(&family_dir) {
        for n in names.flatten() {
            let name = n.file_name().to_string_lossy().into_owned();
            let f = files::text(family_dir.join(&name));
            if name.to_lowercase().contains(&size)
                && !kept.contains(&key(&f))
                && !doomed.iter().any(|d| key(d) == key(&f))
            {
                doomed.push(f);
            }
        }
    }
    let (mut bytes, mut gone) = (0u64, 0u64);
    // A file's marks beside it (that its download finished, that it was prepared) go with it.
    for f in &doomed {
        for target in [f.clone(), format!("{f}.done"), format!("{f}.prepared.json"), format!("{f}.part.chunks")] {
            if let Some(b) = take(Path::new(&target)) {
                bytes += b;
                gone += 1;
            }
        }
    }
    // Its own settings beside it, the run config last: a removal that stopped short leaves it listed, and can be done again.
    let id = &known.id;
    for name in [
        format!("strata-{id}.json.bak"),
        format!("strata-{id}.log"),
        format!("strata-{id}.bat"),
        format!("strata-{id}.cmd"),
        format!("run-{id}.bat"),
        format!("strata-{id}.json"),
    ] {
        let f = dir.join(name);
        if f.exists() {
            let size = room_of(&f);
            if std::fs::remove_file(&f).is_ok() {
                bytes += size;
                gone += 1;
            }
        }
    }
    forget_models();
    // The setting that starts it when Archmarshal starts, if it names this model: it can no longer be started.
    let (last_family, last_model) = last_run();
    if !last_family.is_empty()
        && !last_model.is_empty()
        && same_name(&last_family, &spec.family)
        && same_name(&last_model, &spec.model)
    {
        let _ = write_settings(&json!({ "ai": { "strataModel": "" } }));
    }
    reply(200, &json!({ "ok": true, "gone": gone, "bytes": bytes }))
}
