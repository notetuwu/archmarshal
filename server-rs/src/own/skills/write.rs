// A chat drafting a skill (skill_write): the person reads all of it, then it's kept.
use super::draft::{MAX_EXTRA, MAX_EXTRA_FILES, MAX_SKILL, is_script, line_diff, whole_text};
use super::helpers::{flat, str, text};
use crate::base::*;
use crate::own::OwnContext;
use crate::own::tools::*;
use crate::refuse;
use crate::skills::{check_skill_file, installed_skills, skill_files, write_chat_skill};

pub fn write() -> OwnTool {
    OwnTool {
        name: "skill_write",
        label: ["Write a skill", "Writing a skill", "Wrote a skill"],
        about: Some(|a| text(a.get("name"), 64)),
        saying: None,
        kinds: NOT_TALK,
        risk: Risk::ChangesArchmarshal,
        description: "Drafts a skill (instructions the chat follows for one kind of task) and keeps it, switched on, once the user said yes: the question shows them the whole text (for a skill that's here already, what changes). The only way to write or change a skill: never write its files yourself. Its SKILL.md follows the skill-creator format: front matter with name and description, then the instructions. Extra files are text only (references, templates), no scripts. A skill got from the directory isn't changed here: write one of another name.".into(),
        parameters: json!({
            "type": "object",
            "properties": {
                "name": str("Its name: kebab-case (lowercase letters, digits, hyphens), at most 64 characters, e.g. building-archmarshal-apps. The name of one here changes that one."),
                "description": str("What it does and when to use it, at most 1024 characters, no angle brackets. This is what the chat sees to decide whether to take it up, so name the situations it fits."),
                "text": str("The whole SKILL.md: the instructions in Markdown. Front matter (--- name: … description: … ---) may lead it, saying the same name and description; left out, it's made from them."),
                "files": {
                    "type": "array",
                    "description": "Optional: more files of the skill, which SKILL.md refers to (e.g. reference/checklist.md). Text only, no scripts.",
                    "items": {
                        "type": "object",
                        "properties": { "path": str("Its path in the skill's folder, with /."), "text": str("Its whole text.") },
                        "required": ["path", "text"],
                    },
                },
            },
            "required": ["name", "description", "text"],
        }),
        run: run(write_run),
    }
}

/// The extra files, checked.
fn files_of(a: &Args) -> Res<Vec<(String, String)>> {
    let mut files: Vec<(String, String)> = vec![];
    for f in a.get("files").and_then(Value::as_array).into_iter().flatten() {
        let raw = f.get("path");
        let p = match raw.and_then(Value::as_str) {
            Some(p) => re!(r"^\.?/").replace(&js::trim(p).replace('\\', "/"), "").into_owned(),
            None => String::new(),
        };
        if p.is_empty()
            || p.split('/').any(|s| s.is_empty() || s == "." || s == "..")
            || re!(r"(?i)^[a-z]:").is_match(&p)
            || !re!(r"^[\w./ -]+$").is_match(&p)
        {
            let shown = if p.is_empty() { raw.map(js::text).unwrap_or_else(|| "undefined".into()) } else { p };
            refuse!("\"{shown}\" isn't a path inside the skill's folder (like reference/notes.md).");
        }
        if re!(r"(?i)^(SKILL\.md|\.source\.json)$").is_match(&p) {
            refuse!("{p} isn't an extra file: the skill's own text goes in text.");
        }
        if is_script(&p) {
            refuse!(
                "{p} is a script: a skill written by a chat is instructions only. Put what it would do into the text as steps."
            );
        }
        let Some(t) = f.get("text").and_then(Value::as_str) else { refuse!("Give {p}'s text.") };
        files.push((p, t.replace("\r\n", "\n").replace('\r', "\n")));
    }
    if files.len() > MAX_EXTRA_FILES {
        refuse!("At most {MAX_EXTRA_FILES} extra files.");
    }
    if files.iter().map(|f| js::len(&f.1)).sum::<usize>() > MAX_EXTRA {
        refuse!(
            "Its extra files are longer than {MAX_EXTRA} characters together, more than the user can read in the question. Shorten them."
        );
    }
    Ok(files)
}

async fn write_run(a: Args, ctx: OwnContext) -> Res<Answer> {
    let name = a.get("name").and_then(Value::as_str).map(|n| js::trim(n).to_string()).unwrap_or_default();
    let description = text(a.get("description"), 2000);
    let given = a.get("text").and_then(Value::as_str).filter(|t| !js::trim(t).is_empty());
    let Some(given) = given else { refuse!("Give the skill's text (its SKILL.md).") };
    let whole = whole_text(&name, &description, given)?;
    let mut wrong = check_skill_file(&whole);
    if !re!(r"^[a-z0-9][a-z0-9-]{0,63}$").is_match(&name)
        && !wrong.iter().any(|w| re!(r"kebab|hyphen|characters long").is_match(w))
    {
        wrong.insert(0, format!("The name \"{name}\" must be kebab-case: lowercase letters, digits and hyphens."));
    }
    if !wrong.is_empty() {
        refuse!("Not a valid skill, so nothing was asked or kept:\n- {}", wrong.join("\n- "));
    }
    if js::len(&whole) > MAX_SKILL {
        refuse!(
            "Its SKILL.md is {} characters long; at most {MAX_SKILL}, so the user can read all of it. Move details into extra files, or shorten it.",
            js::len(&whole)
        );
    }
    let files = files_of(&a)?;
    let here = installed_skills().into_iter().find(|s| s.id == name || s.name == name);
    if let Some(h) = here.as_ref().filter(|h| !h.source.is_empty()) {
        refuse!(
            "The skill {0} came from {1}: it isn't changed here (a new version from there would replace it). Write one of another name, and tell the user they may switch {0} off.",
            h.name,
            h.source
        );
    }
    if let Some(h) = here.as_ref().filter(|h| h.id != name) {
        refuse!(
            "A skill named {name} is here already, in the folder {}: it can't be written over from here. Choose another name.",
            h.id
        );
    }
    let before = here.as_ref().and_then(|h| skill_files(&h.id));
    let ask = if let Some(before) = &before {
        let all = std::iter::once(("SKILL.md".to_string(), whole.clone())).chain(files.iter().cloned());
        let changed: Vec<(String, String)> =
            all.filter(|(p, t)| flat(before.get(p).map_or("\u{0}", String::as_str)) != flat(t)).collect();
        if changed.is_empty() {
            return done(format!("The skill {name} already has exactly this text: nothing to change."));
        }
        let by_chat = here.as_ref().is_some_and(|h| h.by_chat == Some(true));
        let shown: String = changed
            .iter()
            .map(|(p, t)| match before.get(p) {
                Some(b) => format!("\n\n—— {p} ——\n{}", line_diff(&flat(b), &flat(t))),
                None => format!("\n\n—— {p} (new) ——\n{t}"),
            })
            .collect();
        format!(
            "Change the skill \"{name}\" ({}) as below, and switch it on? The chat follows its text for requests it fits. What it's for: {description}\n\nWhat changes (- gone, + new):{shown}",
            if by_chat { "written by a chat" } else { "put there by hand" }
        )
    } else {
        let shown: String = files.iter().map(|(p, t)| format!("\n\n—— {p} ——\n{t}")).collect();
        format!(
            "Keep this skill, written by this chat, as \"{name}\" and switch it on? The chat follows its text for requests it fits. What it's for: {description}\n\nIts whole text:\n\n—— SKILL.md ——\n{whole}{shown}"
        )
    };
    Ok(Proposal::new(ask, async move {
        // (Changed meanwhile, by hand or another chat: the user didn't read that. Asked again.)
        let now = installed_skills().into_iter().find(|s| s.id == name);
        let moved = match (&now, &before) {
            (Some(_), Some(b)) => skill_files(&name).unwrap_or_default().iter().any(|(p, t)| b.get(p) != Some(t)),
            (None, None) => false,
            _ => true,
        };
        if moved {
            refuse!("The skill changed since the user was asked: nothing was kept. Ask again.");
        }
        let s = match write_chat_skill(&name, &whole, &files, &ctx.chat_id) {
            Ok(s) => s,
            Err(e) => refuse!("It couldn't be kept: {}", e.message),
        };
        Ok(OwnResult::text(format!(
            "The skill {} is {} and on (Settings → Skills marks it as written by a chat): the chat is offered it from the next message. Tell the user in a sentence what it's for and when it's taken up.",
            s.name,
            if before.is_some() { "changed" } else { "kept" }
        )))
    })
    .into())
}
