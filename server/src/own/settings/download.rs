// Downloading or removing a part (download_part) and the model a new chat starts with (model_default).
use super::browser::{str, text};
use super::read_change::change_run;
use super::read_one::{get, read_one};
use super::which::setting_of;
use super::write_one::write_one;
use crate::base::*;
use crate::own::OwnContext;
use crate::own::tools::*;
use crate::refuse;
use crate::shared::own_settings::{SettingKind, settings};

pub fn download() -> OwnTool {
    let parts: Vec<&str> = settings().iter().filter(|s| s.kind == SettingKind::Installed).map(|s| s.id).collect();
    OwnTool {
        name: "download_part",
        label: ["Download or remove a part", "Downloading or removing a part", "Downloaded or removed a part"],
        about: Some(|a| {
            let item = text(a.get("item"), 200);
            let what = if item.is_empty() { text(a.get("part"), 200) } else { item };
            js::trim(&format!("{} {what}", text(a.get("action"), 200))).to_string()
        }),
        saying: None,
        kinds: ALL,
        risk: Risk::ChangesTheComputer,
        description: "Downloads (installs) or removes a part of Archmarshal that isn't there until it's wanted: a language server for the code editor (part \"lsp\" with item its id, from settings_read find \"lsp\"), a voice-input model (\"voice.whisper\", \"voice.parakeet\", \"voice.ultra\"), or the voices that read answers aloud (\"speech.voices\"). The user is asked first, with what it is and how big.".into(),
        parameters: json!({
            "type": "object",
            "properties": {
                "part": { "type": "string", "enum": parts, "description": "Which part." },
                "item": str("For lsp: the language server's id."),
                "action": {
                    "type": "string",
                    "enum": ["install", "remove"],
                    "description": "install: download it; remove: delete its files.",
                },
            },
            "required": ["part", "action"],
        }),
        run: run(download_run),
    }
}

fn f(v: &Value, path: &[&str]) -> Option<f64> {
    path.iter().try_fold(v, |x, k| x.get(k)).and_then(Value::as_f64)
}

async fn download_run(a: Args, ctx: OwnContext) -> Res<Answer> {
    let s = setting_of(a.get("part"))?;
    if s.kind != SettingKind::Installed {
        refuse!("\"{}\" isn't a download: use setting_change.", s.title);
    }
    let want = match a.get("action").and_then(Value::as_str) {
        Some("install") => true,
        Some("remove") => false,
        _ => refuse!("Say install or remove (action)."),
    };
    let item = text(a.get("item"), 60);
    let mut what = s.title.to_string();
    let mut size = String::new();
    let mut from = format!(
        "from huggingface.co{} into Archmarshal's data folder",
        if s.id == "speech.kokoro" { " and github.com" } else { "" }
    );
    if s.id == "lsp" {
        if !re!(r"^[\w-]{1,40}$").is_match(&item) {
            refuse!("Say which language server (item): its id, from settings_read with find \"lsp\".");
        }
        let b = read_one(s, &ctx, "").await?.unwrap_or(Value::Null);
        let list = b.get("servers").and_then(Value::as_array).cloned().unwrap_or_default();
        let Some(one) = list.iter().find(|x| x.get("id").and_then(Value::as_str) == Some(&item)) else {
            refuse!("There is no language server \"{item}\". settings_read with find \"lsp\" lists them.");
        };
        let name = one.get("name").map(js::text).unwrap_or_default();
        let is = |k: &str| one.get(k).is_some_and(js::truthy);
        if one.get("source").and_then(Value::as_str) != Some("download") {
            refuse!(
                "{name} is a program of the user's own (found on the PATH): Archmarshal doesn't install or remove it."
            );
        }
        if is("installing") {
            return done(format!("{name} is being installed already."));
        }
        if is("ready") == want {
            return done(format!("{name} is {} already.", if want { "installed" } else { "not installed" }));
        }
        if want && !b.get("npm").is_some_and(js::truthy) {
            refuse!(
                "Installing a language server needs npm (it comes with Node.js), and it isn't on this computer's PATH."
            );
        }
        what = format!("the language server for {name}");
        from = "with npm into Archmarshal's data folder".into();
    } else {
        let was = read_one(s, &ctx, "").await?;
        if was == Some(Value::Bool(want)) {
            return done(format!("{} is {} already.", s.title, if want { "downloaded" } else { "not there" }));
        }
        let speech = s.id.starts_with("speech.");
        let b = get(if speech { "/api/voice/speech" } else { "/api/voice" }, "Its size couldn't be read").await?;
        let own = match s.id {
            "speech.voices" => f(&b, &["size"]).unwrap_or(f64::NAN),
            "speech.kokoro" => f(&b, &["kokoro", "size"]).filter(|x| *x != 0.0).unwrap_or(0.0),
            id => f(&b, &[&id[6..], "size"]).filter(|x| *x != 0.0).unwrap_or(0.0),
        };
        let engine_in = b.get("voiceEngine").and_then(|e| e.get("installed")).is_some_and(js::truthy);
        let engine = f(&b, &["voiceEngine", "size"]).filter(|x| *x != 0.0);
        let bytes = own + if engine_in { 0.0 } else { engine.unwrap_or(0.0) };
        if bytes != 0.0 && !bytes.is_nan() {
            size = format!(
                " (about {} MB{})",
                js::num((bytes / 1e6).round()),
                if !engine_in && engine.is_some() { ", the voice engine included" } else { "" }
            );
        }
    }
    let ask = if want {
        format!("Download {what}{size}, {from}?")
    } else {
        format!("Remove {what}? Its files are deleted; it can be downloaded again later.")
    };
    Ok(Proposal::new(ask, async move {
        write_one(s, &Value::Bool(want), &ctx, &item).await?;
        Ok(OwnResult::text(if !want {
            format!("Removed {what}.")
        } else if s.id == "lsp" {
            format!("Installed {what}.")
        } else {
            format!("The download of {what} started; Settings → {} shows how far it is.", s.place)
        }))
    })
    .into())
}

pub fn default_model() -> OwnTool {
    OwnTool {
        name: "model_default",
        label: [
            "Set the model a new chat starts with",
            "Setting the model a new chat starts with",
            "Set the model a new chat starts with",
        ],
        about: Some(|a| text(a.get("model"), 200)),
        saying: None,
        kinds: ALL,
        risk: Risk::ChangesArchmarshal,
        description: "Sets the model a new chat starts with (Settings → Chat). The user is asked first. For the model of this chat, use model_switch.".into(),
        parameters: json!({
            "type": "object",
            "properties": { "model": str("The model's name or id (models_list), or \"none\" for the first that can use tools.") },
            "required": ["model"],
        }),
        run: run(|a, ctx| {
            let mut b = Args::new();
            b.insert("setting".into(), json!("chat.defaultModel"));
            b.insert("value".into(), a.get("model").cloned().unwrap_or(Value::Null));
            change_run(b, ctx)
        }),
    }
}
