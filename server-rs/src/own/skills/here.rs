// The skills here: listing them (skills_list), reading one (skill_show), switching one on or off (skill_switch).
use super::helpers::{NOTE, cut_at, flat, pick, shelf, source_of, str, text};
use crate::base::*;
use crate::own::OwnContext;
use crate::own::tools::*;
use crate::refuse;
use crate::skills::{installed_skills, skill_file, skill_text, switch_skill};

pub fn list() -> OwnTool {
    OwnTool {
        name: "skills_list",
        label: ["Look at the skills", "Looking at the skills", "Looked at the skills"],
        about: None,
        saying: None,
        kinds: ALL,
        risk: Risk::Reads,
        description: "The skills Archmarshal has (Settings → Skills): each one's name and id, whether it's switched on (only those are offered to the chat), where it was got from, whether it comes with scripts, and what it says it's for.".into(),
        parameters: json!({ "type": "object", "properties": {} }),
        run: run(|_a, _ctx| async move {
            let all = installed_skills();
            if all.is_empty() {
                return done(
                    "No skills yet. skills_browse looks in the public directory; skill_add adds one (the user is asked, and sees its text).",
                );
            }
            let lines: Vec<String> = all
                .iter()
                .map(|s| {
                    let from = if !s.source.is_empty() {
                        format!(", from {}", s.source)
                    } else if s.by_chat == Some(true) {
                        ", written by a chat".into()
                    } else {
                        ", put there by hand".into()
                    };
                    format!(
                        "- {} (id {}): {}{from}{}. {}",
                        s.name,
                        s.id,
                        if s.enabled { "on" } else { "off" },
                        if s.scripts { ", comes with scripts" } else { "" },
                        js::cut(&s.description, 300)
                    )
                })
                .collect();
            done(format!("Skills:\n{}\n{NOTE}", lines.join("\n")))
        }),
    }
}

pub fn show() -> OwnTool {
    OwnTool {
        name: "skill_show",
        label: ["Read a skill", "Reading a skill", "Read a skill"],
        about: Some(|a| text(a.get("skill"), 200)),
        saying: None,
        kinds: ALL,
        risk: Risk::Reads,
        description: "A skill's text (its SKILL.md, or another of its files): one that's here (skill: its name or id), or one of the directory before it's added (source and skill, from skills_browse).".into(),
        parameters: json!({
            "type": "object",
            "properties": {
                "skill": str("The skill's name or id (one here), or its id in the directory (with source)."),
                "source": str("For one of the directory: its GitHub repository, owner/name (skills_browse)."),
                "file": str("For one here: another of its files (\"reference/forms.md\"). Left out: SKILL.md."),
            },
            "required": ["skill"],
        }),
        run: run(show_run),
    }
}

async fn show_run(a: Args, _ctx: OwnContext) -> Res<Answer> {
    let source = source_of(a.get("source"));
    if !source.is_empty() {
        let id = text(a.get("skill"), 80);
        let got = (shelf().lookup)(source.clone(), id.clone()).await?;
        if got.text.is_empty() {
            refuse!("The SKILL.md of {id} in {source} couldn't be read right now.");
        }
        let t = flat(&got.text);
        return done(format!(
            "The skill {id} of {source}{}, not added yet. {NOTE}\n\n{}",
            if got.dir.is_empty() { String::new() } else { format!(" (folder {})", got.dir) },
            cut_at(&t, 20_000)
        ));
    }
    let s = pick(a.get("skill"))?;
    let file = text(a.get("file"), 300).replace('\\', "/");
    let file = re!(r"^\.?/").replace(&file, "").into_owned();
    let file = if file.is_empty() { "SKILL.md".to_string() } else { file };
    let got = skill_file(&s.id, &file);
    let others = skill_text(&s.id).map(|t| t.files).unwrap_or_default();
    let Some(got) = got else {
        refuse!(
            "{} has no readable file \"{file}\"{}.",
            s.name,
            if others.is_empty() {
                String::new()
            } else {
                format!(". Its files: SKILL.md, {}", others.iter().take(40).cloned().collect::<Vec<_>>().join(", "))
            }
        );
    };
    let t = flat(&got);
    done(format!(
        "{file} of the skill {} (id {}, {}). {NOTE}\n\n{}{}",
        s.name,
        s.id,
        if s.enabled { "on" } else { "off" },
        cut_at(&t, 20_000),
        if file == "SKILL.md" && !others.is_empty() {
            format!("\n\nIts other files: {}", others.iter().take(60).cloned().collect::<Vec<_>>().join(", "))
        } else {
            String::new()
        }
    ))
}

pub fn switch_one() -> OwnTool {
    OwnTool {
        name: "skill_switch",
        label: ["Switch a skill", "Switching a skill", "Switched a skill"],
        about: Some(|a| text(a.get("skill"), 200)),
        saying: None,
        kinds: ALL,
        risk: Risk::ChangesArchmarshal,
        description: "Switches a skill that's here on (the chat is offered it again) or off (it stays, but isn't offered). The user is asked first.".into(),
        parameters: json!({
            "type": "object",
            "properties": {
                "skill": str("The skill's name or id (skills_list)."),
                "on": { "type": "boolean", "description": "true: on. false: off." },
            },
            "required": ["skill", "on"],
        }),
        run: run(|a, _ctx| async move {
            let s = pick(a.get("skill"))?;
            let on = matches!(a.get("on"), Some(Value::Bool(true))) || a.get("on").and_then(Value::as_str) == Some("true");
            if a.get("on").is_none() {
                refuse!("Say whether to switch it on or off (on: true or false).");
            }
            if s.enabled == on {
                return done(format!("{} is {} already.", s.name, if on { "on" } else { "off" }));
            }
            let ask = if on {
                format!("Switch the skill \"{}\" on? The chat is offered it again for requests it fits.", s.name)
            } else {
                format!(
                    "Switch the skill \"{}\" off? It stays here, but the chat isn't offered it until it's switched on again.",
                    s.name
                )
            };
            Ok(Proposal::new(ask, async move {
                if let Err(e) = switch_skill(&s.id, on) {
                    refuse!("{} Nothing was changed.", e.message);
                }
                Ok(OwnResult::text(format!(
                    "{} is {} now{}.",
                    s.name,
                    if on { "on" } else { "off" },
                    if on { ": the chat is offered it from the next message" } else { "" }
                )))
            })
            .into())
        }),
    }
}
