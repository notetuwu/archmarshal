// Archmarshal's own tools: a project's automations for a chat (crate::automations). It may look at them, propose one
// (or a change to one) and run one. The person reads every step, command and script whole in the question, in every
// mode, and only their yes keeps it; switching one on or off and deleting are the person's, on the project's page.
mod write;

use super::Kind;
use super::git::common::{ago, project_for, project_param};
use super::tools::*;
use crate::automations::{last_run, list, run_now, runs_of};
use crate::base::*;
use crate::own::OwnContext;
use crate::refuse;
use crate::shared::automations::{Automation, AutomationRun, AutomationState};

pub fn tools() -> Vec<OwnTool> {
    vec![look(), write::write(), run_one()]
}

/// For the system prompts.
pub fn automations_guide(kind: Kind) -> String {
    let look = "A project's automations, small things that run by themselves (after a command, when a file changes, after a chat's turn, at a time): see them and their last runs (automations_list), run one now (automation_run).";
    if kind == Kind::Talk {
        return format!("{look} Making or changing one needs a written chat, where the user can read it whole.");
    }
    format!(
        "{look} When the user wants something done by itself from now on (\"copy dist to my server folder after each build\"), propose one with automation_write rather than writing hooks or scheduled tasks: the user reads all of it in the question, and it's kept only on their yes. They switch them on and off, change and delete them in the project's menu → Automations."
    )
}

fn state(r: &AutomationRun) -> String {
    let how = match r.state {
        AutomationState::Running => "running now",
        AutomationState::Done => "worked",
        AutomationState::Failed => "failed",
        AutomationState::Stopped => "was stopped",
        AutomationState::Timeout => "was stopped: it took too long",
    };
    let note = r.note.as_deref().map(|n| format!(" ({n})")).unwrap_or_default();
    format!("{how}, started {}{note}", ago(r.started_at))
}

fn look() -> OwnTool {
    OwnTool {
        name: "automations_list",
        label: ["Look at the automations", "Looking at the automations", "Looked at the automations"],
        about: None,
        saying: None,
        kinds: ALL,
        risk: Risk::Reads,
        description: "A project's automations: each one's name and id, whether it's switched on, what starts it, its steps with their commands and scripts, how its last run went, and the end of what a failed one printed.".into(),
        parameters: json!({ "type": "object", "properties": { "project": project_param() } }),
        run: run(|a, ctx| async move {
            let p = project_for(a.get("project"), &ctx)?;
            let all = list(&p.id);
            if all.is_empty() {
                return done(format!("\"{}\" has no automations.", p.name));
            }
            let each = all.iter().map(|x| {
                let last = last_run(&p.id, &x.id);
                let ran = last.as_ref().map_or("It hasn't run yet.".into(), |r| format!("Last run: {}.", state(r)));
                let failed = last.filter(|r| r.state == AutomationState::Failed);
                let end = failed.map(|r| format!("\nThe end of what it printed:\n{}", printed(&p.id, &r.id)));
                let on = if x.on { "on" } else { "off" };
                format!("[{}, {on}] {}\n{ran}{}", x.id, x.whole(), end.unwrap_or_default())
            });
            done(format!("The automations of \"{}\":\n\n{}", p.name, each.collect::<Vec<_>>().join("\n\n")))
        }),
    }
}
/// The end of what a run printed.
fn printed(project: &str, run: &str) -> String {
    let out = runs_of(project).iter().find(|r| r.borrow().id == run).and_then(|r| r.borrow().output.clone());
    let out = re!(r"\x1b\[[0-9;?]*[A-Za-z]").replace_all(&out.unwrap_or_default(), "").into_owned();
    let out = js::from(out.trim_end(), -3000).to_string();
    if out.is_empty() { "(nothing)".into() } else { out }
}

/// The automation a model means: its id, or its name.
fn find(project: &str, said: &str) -> Res<Automation> {
    let all = list(project);
    let low = said.to_lowercase();
    let hit = all.iter().find(|a| a.id == said).or_else(|| all.iter().find(|a| a.name.to_lowercase() == low));
    match hit {
        Some(a) => Ok(a.clone()),
        None => refuse!("There is no automation \"{}\" here. automations_list shows them.", js::cut(said, 80)),
    }
}

fn run_one() -> OwnTool {
    OwnTool {
        name: "automation_run",
        label: ["Run an automation", "Running an automation", "Ran an automation"],
        about: Some(|a| super::git::common::text(a.get("automation"), 80)),
        saying: None,
        kinds: ALL,
        risk: Risk::ChangesTheComputer,
        description: "Runs one of a project's automations now (the user is asked first, with its steps), and answers how it went and the end of what it printed. One that takes longer than a couple of minutes goes on by itself: look later with automations_list.".into(),
        parameters: json!({
            "type": "object",
            "properties": { "project": project_param(), "automation": str("Its name or id (automations_list).") },
            "required": ["automation"],
        }),
        run: run(run_it),
    }
}
async fn run_it(a: Args, ctx: OwnContext) -> Res<Answer> {
    let p = project_for(a.get("project"), &ctx)?;
    let it = find(&p.id, &super::git::common::text(a.get("automation"), 80))?;
    let ask = format!("Run this automation of \"{}\" now, as you, in {}?\n\n{}", p.name, p.folder, it.whole());
    Ok(Proposal::new(ask, async move {
        if find(&p.id, &it.id).ok().as_ref() != Some(&it) {
            refuse!("The automation changed since the user was asked: nothing was run. Ask again.");
        }
        let run = run_now(&p.id, &it.id)?;
        let until = js::now() + if ctx.kind == Kind::Talk { 20_000 } else { 120_000 };
        loop {
            let all = runs_of(&p.id);
            let r = all.iter().find(|r| r.borrow().id == run.id).map(|r| r.borrow().clone());
            match r {
                Some(r) if r.state == AutomationState::Running => {}
                Some(r) => {
                    let end = printed(&p.id, &r.id);
                    return Ok(OwnResult::text(format!("\"{}\" {}.\nIt printed:\n{end}", it.name, state(&r))));
                }
                None => refuse!("Its run isn't kept any more."),
            }
            if js::now() > until || ctx.signal.as_ref().is_some_and(Signal::aborted) {
                return Ok(OwnResult::text(
                    "It's still running, and goes on by itself: look with automations_list later.",
                ));
            }
            sleep(250).await;
        }
    })
    .into())
}
