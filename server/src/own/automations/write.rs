// A chat proposing an automation, or a change to one (automation_write): the person reads all of it, then it's kept.
use super::find;
use crate::automations::{automation_of, list, save};
use crate::base::*;
use crate::own::OwnContext;
use crate::own::git::common::{project_for, project_param, text};
use crate::own::tools::*;
use crate::refuse;

fn one_of(what: &str, all: &[&str]) -> Value {
    json!({ "type": "string", "enum": all, "description": what })
}

pub fn write() -> OwnTool {
    OwnTool {
        name: "automation_write",
        label: ["Propose an automation", "Proposing an automation", "Proposed an automation"],
        about: Some(|a| text(a.get("name"), 80)),
        saying: None,
        kinds: NOT_TALK,
        risk: Risk::ChangesArchmarshal,
        description: "Proposes an automation for a project (or, with id, a change to one: give all of it again), kept and switched on once the user said yes; the question shows them every step, command and script whole. It runs as the user, in the project's folder, without asking again. Paths are relative to the project's folder or absolute; \"*\" may stand in the last part (\"dist/*\": what's in dist); {date} and {time} are filled in in a step's `to`. Copying and moving go INTO the folder `to`, replacing what has the same name there; zip leaves out node_modules. Prefer the ready-made steps; use a script only for what they can't do, and keep it short enough to read.".into(),
        parameters: json!({
            "type": "object",
            "properties": {
                "project": project_param(),
                "id": str("Only to change one that's there: its id or name (automations_list)."),
                "name": str("A short name in plain words, like \"Copy the build to the server\"."),
                "start": {
                    "type": "object",
                    "description": "What starts it.",
                    "properties": {
                        "kind": one_of("command: after a command a chat ran in the project's folder (or another automation ran) worked. files: when something at a path changed. turn: after a chat's turn that changed files. daily, every: by the clock. hand: only by the Run button.", &["command", "files", "turn", "daily", "every", "hand"]),
                        "command": str("For command: how it begins, like \"npm run build\"."),
                        "path": str("For files: the file or folder."),
                        "at": str("For daily: HH:MM."),
                        "minutes": { "type": "number", "description": "For every: how many minutes." },
                    },
                    "required": ["kind"],
                },
                "steps": {
                    "type": "array",
                    "description": "What it does, one after another; it stops at the first that fails.",
                    "items": {
                        "type": "object",
                        "properties": {
                            "do": one_of("What this step does.", &["copy", "move", "zip", "delete", "run", "script"]),
                            "from": str("For copy, move, zip: what."),
                            "to": str("For copy, move: the folder it goes into. For zip: the .zip file."),
                            "path": str("For delete: what (to the Recycle Bin on Windows)."),
                            "command": str("For run: one line for the system's shell (cmd.exe on Windows)."),
                            "lang": one_of("For script.", &["powershell", "bash", "python", "node"]),
                            "text": str("For script: the whole script."),
                        },
                        "required": ["do"],
                    },
                },
            },
            "required": ["name", "start", "steps"],
        }),
        run: run(write_run),
    }
}

async fn write_run(a: Args, ctx: OwnContext) -> Res<Answer> {
    let p = project_for(a.get("project"), &ctx)?;
    let mut new = match automation_of(&Value::Object(a.clone())) {
        Ok(n) => n,
        Err(e) => refuse!("Nothing was asked or kept: {e}"),
    };
    new.on = true;
    new.by_chat = Some(ctx.chat_id.clone());
    let said = text(a.get("id"), 80);
    let was = if said.is_empty() { None } else { Some(find(&p.id, &said)?) };
    let same = was.as_ref().is_some_and(|w| w.on && w.whole() == new.whole());
    if same {
        return done("It is exactly like that already: nothing to change.");
    }
    let what = match &was {
        Some(_) => format!("Change this automation of \"{}\" and switch it on?", p.name),
        None => format!("Keep this automation in \"{}\" and switch it on?", p.name),
    };
    let before = was.as_ref().map(|w| format!("\n\nUntil now:\n\n{}", w.whole())).unwrap_or_default();
    let ask = format!(
        "{what} It runs by itself, as you, in {}, without asking again.\n\n{}{before}",
        p.folder,
        new.whole().trim_end()
    );
    Ok(Proposal::new(ask, async move {
        // (Changed meanwhile, by hand or another chat: the user didn't read that.)
        let id = was.as_ref().map(|w| w.id.clone());
        if was.is_some() && list(&p.id).into_iter().find(|x| Some(&x.id) == id.as_ref()) != was {
            refuse!("The automation changed since the user was asked: nothing was kept. Ask again.");
        }
        let kept = match save(&p.id, id.as_deref(), new) {
            Ok(k) => k,
            Err(e) => refuse!("It couldn't be kept: {}", e.message),
        };
        Ok(OwnResult::text(format!(
            "The automation \"{}\" ({}) is kept and on. It starts: {}. Tell the user in a sentence what it does and when, and that it's in the project's menu → Automations.",
            kept.name,
            kept.id,
            kept.start.words()
        )))
    })
    .into())
}
