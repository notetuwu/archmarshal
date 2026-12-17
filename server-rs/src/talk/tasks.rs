// The tasks a conversation started: which they are, how each stands, what one waits for, and the news of it.
use crate::base::*;
use crate::projects::read_project;
use crate::runs::{last_answer, run_state};
use crate::shared::code::{CodeAllow, CodeStep, StepKind, StepStatus};
use crate::shared::projects::{Project, RunState};
use crate::shared::types::{Chat, Part, ToolStatus};
use crate::store::{ChatInfo, chat_info, chat_infos, read_chat};
use indexmap::IndexSet;
use std::cell::RefCell;
use std::collections::HashMap;

pub const MAX_STARTS: usize = 4;
thread_local! {
    /// The tasks each conversation started (by its chat), as far as this server knows; read from the chats once.
    static STARTED: RefCell<HashMap<String, IndexSet<String>>> = RefCell::default();
}
/// The tasks a conversation started, oldest first.
pub fn tasks_of(conductor: &str) -> Vec<String> {
    if let Some(s) = STARTED.with_borrow(|m| m.get(conductor).map(|s| s.iter().cloned().collect())) {
        return s;
    }
    let s: IndexSet<String> =
        chat_infos().iter().filter(|c| c.started_by.as_deref() == Some(conductor)).map(|c| c.id.clone()).collect();
    let list = s.iter().cloned().collect();
    STARTED.with_borrow_mut(|m| m.insert(conductor.to_string(), s));
    list
}
pub fn add_task(conductor: &str, id: &str) {
    tasks_of(conductor);
    STARTED.with_borrow_mut(|m| m.entry(conductor.to_string()).or_default().insert(id.to_string()));
}
fn infos(conductor: &str) -> Vec<Rc<ChatInfo>> {
    tasks_of(conductor).iter().filter_map(|id| chat_info(id)).collect()
}

pub fn name_of(id: &str) -> &str {
    let after = id.find("::").map_or(id, |i| &id[i + 2..]);
    if after.is_empty() { id } else { after }
}
/// What a task is doing now.
pub fn state_of(id: &str) -> (RunState, String) {
    let r = run_state(id);
    let state = r.as_ref().map_or(RunState::Idle, |r| r.state);
    let doing = r.filter(|r| r.state != RunState::Idle).and_then(|r| r.doing).unwrap_or_default();
    (state, doing)
}
/// Where the conversation's tasks work: the chat's project, its folder, or nowhere (plain chats with the apps).
pub struct Place {
    pub project: Option<Project>,
    pub folder: String,
    pub allow: CodeAllow,
}
pub fn where_of(me: &Chat) -> Place {
    let project = me.project.as_deref().filter(|p| !p.is_empty()).and_then(read_project);
    let folder = [me.place.as_ref().map(|p| p.path.as_str()), me.code.as_ref().map(|c| c.folder.as_str())]
        .into_iter()
        .flatten()
        .chain(project.as_ref().map(|p| p.folder.as_str()))
        .find(|f| !f.is_empty())
        .unwrap_or("")
        .to_string();
    // (Bypass is never reached by voice: a task asks for what isn't plainly safe. Plan mode and Keep going aren't for
    // tasks.)
    let was = me.code.as_ref().map(|c| c.allow).or(project.as_ref().map(|p| p.defaults.allow)).unwrap_or_default();
    let allow = match was {
        CodeAllow::All | CodeAllow::Edits => CodeAllow::Edits,
        _ => CodeAllow::Ask,
    };
    Place { project, folder, allow }
}

/// The task a model means: by its id (or the start of it), or its title.
pub fn pick(conductor: &str, said: &Value) -> Res<Chat> {
    let q = js::trim(&js::text(if js::truthy(said) { said } else { &Value::Null })).to_string();
    let all = infos(conductor);
    if q.is_empty() {
        bail!("Say which task: its id or its title (tasks_list).");
    }
    let low = q.to_lowercase();
    let near: Vec<&Rc<ChatInfo>> =
        all.iter().filter(|c| c.id.starts_with(&q) || c.title.to_lowercase().contains(&low)).collect();
    let hit = all
        .iter()
        .find(|c| c.id == q)
        .or_else(|| all.iter().find(|c| c.title.to_lowercase() == low))
        .or_else(|| if near.len() == 1 { Some(near[0]) } else { None });
    hit.and_then(|h| read_chat(&h.id))
        .ok_or_else(|| fail!("There is no task \"{}\". tasks_list shows the ones there are.", js::cut(&q, 80)))
}

/// The step a task waits on the person for, if any (saved with the chat while it asks).
pub fn asking_of(task: &Chat) -> Option<CodeStep> {
    let parts = task.messages.last().and_then(|m| m.parts.as_deref()).unwrap_or_default();
    for p in parts {
        if let Part::Code(s) = p
            && s.status == StepStatus::Asking
        {
            return Some(s.clone());
        }
    }
    // (One of Archmarshal's own tools in a task that is a plain chat: answered the same way, server/own/tools/.)
    parts.iter().find_map(|p| match p {
        Part::Tool(t) if t.status == ToolStatus::Asking => Some(CodeStep {
            id: t.id.clone(),
            tool: t.name.clone(),
            kind: StepKind::Other,
            label: t.ask.clone().filter(|a| !a.is_empty()).unwrap_or_else(|| t.label.clone()),
            status: StepStatus::Asking,
            once: Some(true),
            ask: t.ask.clone().filter(|a| !a.is_empty()),
            ..CodeStep::default()
        }),
        _ => None,
    })
}
/// What it waits for, in words the conductor can say.
pub fn ask_words(s: &CodeStep) -> String {
    match s.kind {
        StepKind::Question => {
            let each: Vec<String> = s
                .questions
                .as_deref()
                .unwrap_or_default()
                .iter()
                .map(|q| {
                    let labels: Vec<&str> = q.options.iter().map(|o| o.label.as_str()).collect();
                    let answers =
                        if labels.is_empty() { String::new() } else { format!(" (answers: {})", labels.join(" / ")) };
                    format!("{}{answers}", q.q)
                })
                .collect();
            let said = each.join(" ");
            format!("It asks: {}", if said.is_empty() { &s.label } else { &said })
        }
        StepKind::Plan => {
            format!("It has a plan to approve before it starts:\n{}", js::cut(s.plan.as_deref().unwrap_or(""), 1500))
        }
        _ => {
            let what = s.ask.as_deref().filter(|a| !a.is_empty()).unwrap_or(&s.label);
            let on = match (s.command.as_deref().filter(|c| !c.is_empty()), s.file.as_deref().filter(|f| !f.is_empty()))
            {
                (Some(c), _) => format!(" ({})", js::cut(c, 300)),
                (None, Some(f)) => format!(" ({f})"),
                _ => String::new(),
            };
            let why =
                s.note.as_deref().filter(|n| !n.is_empty()).map_or(String::new(), |n| format!(". Why it asks: {n}"));
            format!("It wants to: {what}{on}{why}")
        }
    }
}

/// The message a task's news is to the conductor; None: nothing new to say of it.
pub fn news_of(conductor: &str, task_id: &str) -> Option<(String, String)> {
    let task = read_chat(task_id).filter(|t| t.started_by.as_deref() == Some(conductor))?;
    let (state, doing) = state_of(task_id);
    let text = match state {
        RunState::Working => return None,
        RunState::Waiting => {
            format!("Waiting for the person. {}", asking_of(&task).map_or(doing, |s| ask_words(&s)))
        }
        RunState::Error => format!("Stopped with an error: {}", if doing.is_empty() { "unknown" } else { &doing }),
        RunState::Idle => format!("Finished. Its report:\n{}", js::cut(&last_answer(task_id), 3000)),
    };
    Some((text, task.title))
}

/// How the conversation's tasks stand, for the model: with the person's message, never in the instructions, which
/// would make a model on this computer read everything again whenever a task moves on (chat/, `note`).
pub fn tasks_now(me: &Chat) -> String {
    let all = infos(&me.id);
    let now: Vec<String> = all[all.len().saturating_sub(8)..]
        .iter()
        .map(|c| format!("- {} \"{}\": {}", js::cut(&c.id, 8), c.title, state_of(&c.id).0))
        .collect();
    if now.is_empty() { String::new() } else { format!("Your tasks so far:\n{}", now.join("\n")) }
}
