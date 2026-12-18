// The public skills directory: browsing it (skills_browse) and adding a skill from it (skill_add).
use super::helpers::{SHOWN, flat, shelf, source_of, str, text};
use crate::base::*;
use crate::own::OwnContext;
use crate::own::tools::*;
use crate::refuse;
use crate::skills::{installed_skills, read_skill_file, skill_folder};

pub fn browse() -> OwnTool {
    OwnTool {
        name: "skills_browse",
        label: ["Browse the skills directory", "Browsing the skills directory", "Browsed the skills directory"],
        about: Some(|a| text(a.get("words"), 60)),
        saying: None,
        kinds: ALL,
        risk: Risk::Reads,
        description: "The public skills directory (skills.sh), as Settings → Skills browses it: the skills for some words, or the most installed ones; each with its GitHub repository (source), its id there, how often it was installed, and whether it's here already. Only the words are sent, so no names or private details.".into(),
        parameters: json!({
            "type": "object",
            "properties": {
                "words": str("What the skills should be about, in one to three plain words (\"pdf forms\"). Left out: the most installed ones."),
            },
        }),
        run: run(browse_run),
    }
}

async fn browse_run(a: Args, _ctx: OwnContext) -> Res<Answer> {
    let q = text(a.get("words"), 60);
    let found = match (shelf().browse)(q.clone()).await {
        Ok(f) => f.as_array().cloned().unwrap_or_default(),
        Err(e) => refuse!("The directory can't be read right now: {}", e.message),
    };
    if found.is_empty() {
        return done(format!("The directory has nothing for \"{q}\". Try other words."));
    }
    let f = |s: &Value, k: &str| s.get(k).map(js::text).unwrap_or_default();
    let lines: Vec<String> = found
        .iter()
        .take(25)
        .map(|s| {
            format!(
                "- {}: source {}, skill {}, {} installs{}",
                f(s, "name"),
                f(s, "source"),
                f(s, "skillId"),
                f(s, "installs"),
                if s.get("installed").is_some_and(js::truthy) { ", here already" } else { "" }
            )
        })
        .collect();
    done(format!(
        "{} in the directory:\n{}\n\nskill_show (source and skill) reads one; skill_add adds one (the user is asked, and sees its text).",
        if q.is_empty() { "The most installed skills".to_string() } else { format!("Skills for \"{q}\"") },
        lines.join("\n")
    ))
}

pub fn add() -> OwnTool {
    OwnTool {
        name: "skill_add",
        label: ["Add a skill", "Adding a skill", "Added a skill"],
        about: Some(|a| text(a.get("skill"), 200)),
        saying: None,
        kinds: NOT_TALK,
        risk: Risk::ChangesArchmarshal,
        description: "Adds a skill of the public directory (from its GitHub repository) and switches it on, as Settings → Skills does. The user is asked first, and the question shows the skill's text (its SKILL.md): they decide having read it. A skill whose text changed on GitHub meanwhile isn't kept.".into(),
        parameters: json!({
            "type": "object",
            "properties": {
                "source": str("Its GitHub repository, owner/name (skills_browse)."),
                "skill": str("Its id there (skills_browse)."),
            },
            "required": ["source", "skill"],
        }),
        run: run(add_run),
    }
}

async fn add_run(a: Args, _ctx: OwnContext) -> Res<Answer> {
    let source = source_of(a.get("source"));
    let id = text(a.get("skill"), 80);
    if !re!(r"^[\w.-]{1,60}/[\w.-]{1,100}$").is_match(&source) {
        refuse!("Give the repository as owner/name (skills_browse lists it as source).");
    }
    if !re!(r"^[\w.\- ]{1,80}$").is_match(&id) {
        refuse!("Give the skill's id in the directory (skills_browse lists it as skill).");
    }
    if let Some(here) = installed_skills().into_iter().find(|s| s.id.to_lowercase() == id.to_lowercase()) {
        return done(format!(
            "A skill {} (id {}) is here already{}.",
            here.name,
            here.id,
            if here.enabled { "" } else { ", switched off (skill_switch switches it on)" }
        ));
    }
    let got = (shelf().lookup)(source.clone(), id.clone()).await?;
    if got.text.is_empty() {
        refuse!(
            "The SKILL.md of {id} in {source} couldn't be read, so it isn't added: the user sees a skill's text before it's added. Try again later, or the user adds it in Settings → Skills."
        );
    }
    let t = flat(&got.text);
    let head = read_skill_file(&t).unwrap_or_default();
    let place = format!(
        "github.com/{source}{}",
        if got.dir.is_empty() { String::new() } else { format!("/tree/HEAD/{}", got.dir) }
    );
    let n = js::len(&t);
    let ask = format!(
        "Add the skill \"{}\" from {place} and switch it on? The chat follows its text for requests it fits. Its text{}:\n\n{}{}",
        if head.name.is_empty() { &id } else { &head.name },
        if n > SHOWN { format!(" (the first {SHOWN} characters)") } else { String::new() },
        js::cut(&t, SHOWN),
        if n > SHOWN { format!("\n\n(…{} more characters, at {place})", n - SHOWN) } else { String::new() }
    );
    Ok(Proposal::new(ask, async move {
        let s = match (shelf().install)(source, id).await {
            Ok(s) => s,
            Err(e) => refuse!("It couldn't be added: {}", e.message),
        };
        // (What was got is what the user read: otherwise it goes again.)
        let dir = skill_folder(&s.id);
        let now = dir.as_ref().and_then(|d| std::fs::read_to_string(std::path::Path::new(d).join("SKILL.md")).ok());
        if flat(&now.unwrap_or_default()) != t {
            if let Some(d) = &dir {
                let _ = std::fs::remove_dir_all(d);
            }
            refuse!(
                "The skill's text on GitHub isn't the text the user was shown (it changed meanwhile): it wasn't kept. Ask again."
            );
        }
        Ok(OwnResult::text(format!(
            "The skill {} (id {}) is added and on: the chat is offered it from the next message.{}",
            s.name,
            s.id,
            if s.scripts { " It comes with scripts, which a plain chat can't run: it follows the instructions only." } else { "" }
        )))
    })
    .into())
}
