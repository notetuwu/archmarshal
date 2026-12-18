// Reading the settings (settings_read) and changing one (setting_change).
use super::browser::{str, text};
use super::read_one::{get, read_one};
use super::value::{same_value, say, say_start, value_of};
use super::which::{line, never_of, problems, setting_of};
use super::write_one::write_one;
use crate::base::*;
use crate::own::OwnContext;
use crate::own::tools::*;
use crate::refuse;
use crate::shared::own_settings::{self as table, SettingDef, SettingKind, never_answer, say_value, settings};

pub fn read() -> OwnTool {
    OwnTool {
        name: "settings_read",
        label: ["Look at the settings", "Looking at the settings", "Looked at the settings"],
        about: Some(|a| text(a.get("find"), 200)),
        saying: None,
        kinds: ALL,
        risk: Risk::Reads,
        description: "Archmarshal's settings a chat may read and change for the user, each with its id, its title and place in Settings, its value now and what it may be. `find` narrows them to those whose id, title or place has these words (\"strata\", \"voice\", \"theme\"). API keys, sign-ins, accounts, servers' addresses, what apps may use, approvals and what's kept from the model are never read or changed by a chat: the answer says where in Settings the user does that.".into(),
        parameters: json!({
            "type": "object",
            "properties": { "find": str("Words of the setting's name or place (left out: all of them).") },
        }),
        run: run(read_run),
    }
}

async fn read_run(a: Args, ctx: OwnContext) -> Res<Answer> {
    let q = text(a.get("find"), 200).to_lowercase();
    if !q.is_empty() {
        let exact = settings().iter().any(|s| s.id.to_lowercase() == q || s.title.to_lowercase() == q);
        if let Some(n) = (!exact).then(|| never_of(&q)).flatten() {
            refuse!("{}", never_answer(n));
        }
    }
    let words: Vec<&str> = q.split_whitespace().collect();
    let hits: Vec<&SettingDef> = settings()
        .iter()
        .filter(|s| {
            let all = format!("{} {} {} {}", s.id, s.title, s.place, s.about).to_lowercase();
            words.iter().all(|w| all.contains(w))
        })
        .collect();
    if hits.is_empty() {
        refuse!("No setting a chat can read fits \"{q}\". settings_read without find lists them all.");
    }
    let full = hits.len() <= 8;
    let lines = futures_util::future::join_all(hits.iter().map(|s| line(s, &ctx, full))).await;
    done(format!(
        "{}\n\nChange one with setting_change (downloads: download_part). Asked of the user first.",
        lines.join("\n")
    ))
}

pub fn change() -> OwnTool {
    OwnTool {
        name: "setting_change",
        label: ["Change a setting", "Changing a setting", "Changed a setting"],
        about: Some(|a| text(a.get("setting"), 200)),
        saying: None,
        kinds: ALL,
        risk: Risk::ChangesArchmarshal,
        description: "Changes one of Archmarshal's settings (settings_read lists them, with what each may be). The user is asked first, with the setting's name and the old and new value. Settings kept in the browser are set in the page of this chat. Downloads (language servers, voice) go through download_part. Never for keys, sign-ins, accounts, servers' addresses, what apps may use, approvals or what's kept from the model: refused, with where in Settings the user does it.".into(),
        parameters: json!({
            "type": "object",
            "properties": {
                "setting": str("The setting's id (from settings_read), or its title."),
                "value": str("Its new value, as settings_read says it may be (\"on\", \"off\", \"128k\", \"Female voice 2\", a model's name, a text)."),
            },
            "required": ["setting", "value"],
        }),
        run: run(change_run),
    }
}

pub async fn change_run(a: Args, ctx: OwnContext) -> Res<Answer> {
    if !problems().is_empty() {
        refuse!("Settings can't be changed from a chat right now.");
    }
    let s = setting_of(a.get("setting"))?;
    if s.read_only == Some(true) {
        refuse!("\"{}\" can only be read. The user does the rest in Settings → {}.", s.title, s.place);
    }
    if s.risk != table::Risk::Archmarshal || s.kind == SettingKind::Installed {
        refuse!("\"{}\" is a download: use download_part.", s.title);
    }
    let v = value_of(s, a.get("value"), &ctx).await?;
    let was = read_one(s, &ctx, "").await.ok().flatten();
    if s.id == "voice.input" {
        let b = get("/api/voice", "Voice input couldn't be read").await?;
        let key = js::text(&v);
        if !b.get(&key).and_then(|x| x.get("installed")).is_some_and(js::truthy) {
            refuse!(
                "{} isn't downloaded: download it first (download_part voice.{key}), after the user said yes to that.",
                say_value(s, Some(&v))
            );
        }
    }
    let to_compare = if s.id == "start" { say_start(&v) } else { v.clone() };
    if was.as_ref().is_some_and(|w| same_value(w, &to_compare)) {
        return done(format!("\"{}\" is {} already: nothing to change.", s.title, say(s, &v)));
    }
    let desktop = if s.id == "chat.alerts" && v.as_str() == Some("desktop") {
        " (The browser has to allow notifications too: if it hasn't, the user allows them in Settings → Chat.)"
    } else {
        ""
    };
    let ask = format!(
        "Change \"{}\" (Settings → {}) from {} to {}?",
        s.title,
        s.place,
        was.as_ref().map_or_else(|| "what it is now".to_string(), |w| say(s, w)),
        say(s, &v)
    );
    Ok(Proposal::new(ask, async move {
        write_one(s, &v, &ctx, "").await?;
        let strata = s.id.starts_with("strata.")
            && !s.id.ends_with("hinking")
            && s.id != "strata.autostart"
            && s.id != "strata.keepLoaded";
        Ok(OwnResult::text(format!(
            "\"{}\" is {} now.{desktop}{}",
            s.title,
            say(s, &v),
            if strata {
                " It applies when Strata's model next starts (strata_restart starts it again now, if the user wants)."
            } else {
                ""
            }
        )))
    })
    .into())
}
