// The conductor's tools, as a built-in app: starting a background task, and passing on the person's answer to one.
use super::TalkTurn;
use super::tasks::{MAX_STARTS, add_task, asking_of, name_of, pick, state_of, where_of};
use crate::ai::find_model;
use crate::apps::{LiveApp, LiveTool, RunTool, ToolDone};
use crate::base::*;
use crate::chat::{CodeAsked, TurnRequest};
use crate::code::harness::{approve, can_code};
use crate::projects::{NewChat, new_project_chat};
use crate::runs::start_run;
use crate::shared::code::{CodeState, StepKind};
use crate::shared::projects::{FromChat, RunState};
use crate::shared::protocol::ToolResult;
use crate::shared::types::Grants;
use crate::store::{new_chat, read_chat, write_chat};
use std::cell::Cell;

pub fn str_param(description: &str) -> Value {
    json!({ "type": "string", "description": description })
}
fn words(v: Option<&Value>, max: usize) -> String {
    js::cut(js::trim(&js::text(v.unwrap_or(&Value::Null))), max).to_string()
}
pub fn said(text: String) -> ToolDone {
    ToolDone { result: ToolResult { text, card: None, open: None }, made: None, pictures: vec![] }
}
pub fn tool(name: &str, label: &str, description: String, parameters: Value, run: RunTool) -> LiveTool {
    LiveTool {
        name: name.into(),
        label: label.into(),
        description,
        parameters,
        hidden: false,
        listed: None,
        saying: None,
        run,
    }
}

async fn start(conductor: String, t: TalkTurn, starts: Rc<Cell<usize>>, a: Map<String, Value>) -> Res<ToolDone> {
    let task = words(a.get("task"), 100_000);
    let me = read_chat(&conductor);
    if task.is_empty() {
        bail!("Say what the task should do (task).");
    }
    let Some(me) = me else { bail!("This conversation isn't there any more.") };
    starts.set(starts.get() + 1);
    if starts.get() > MAX_STARTS {
        bail!("At most {MAX_STARTS} tasks can be started at once. Tell the user where things stand.");
    }
    let Some(found) = find_model(&t.work) else {
        let work = if t.work.is_empty() { "(none)" } else { &t.work };
        bail!("The work model {work} isn't set up. Tell the user to pick a model in the chat.");
    };
    let w = where_of(&me);
    let coder = !w.folder.is_empty() && can_code(&found.provider);
    let title = Some(words(a.get("title"), 80))
        .filter(|t| !t.is_empty())
        .unwrap_or_else(|| js::cut(&re!(r"\s+").replace_all(&task, " "), 50).to_string());
    let told = format!(
        "{task}\n\n(You were started as a background task by a conversation with the user, who isn't reading along. When you're done, end with a short, complete report of what you did and found: it is passed on to them as it is. Don't message other chats.)"
    );
    let id = match &w.project {
        Some(p) if coder => {
            let o = NewChat {
                model: Some(t.work.clone()),
                allow: Some(w.allow),
                worktree: false,
                title: Some(title),
                started_by: Some(conductor.clone()),
            };
            new_project_chat(&p.id, o).await?
        }
        _ => {
            let mut c = new_chat();
            c.title = title;
            c.started_by = Some(conductor.clone());
            if coder {
                c.code = Some(CodeState { folder: w.folder.clone(), allow: w.allow, ..CodeState::default() });
            }
            write_chat(&c)?;
            c.id
        }
    };
    let Some(made) = read_chat(&id) else { bail!("The task couldn't be made.") };
    add_task(&conductor, &id);
    let folder = made.code.as_ref().map(|c| c.folder.clone()).filter(|f| !f.is_empty()).unwrap_or(w.folder);
    start_run(
        TurnRequest {
            chat_id: Some(id.clone()),
            text: told,
            model: t.work.clone(),
            tools: true,
            code: coder.then(|| CodeAsked { folder: folder.clone(), allow: w.allow }),
            from: Some(FromChat { chat_id: conductor, title: me.title }),
            ..TurnRequest::default()
        },
        vec![],
    )
    .await?;
    let at = if coder { format!(" in {folder}") } else { String::new() };
    Ok(said(format!(
        "Started \"{}\" (task {id}) with {}{at}. You'll hear when it's done or needs the user.",
        made.title,
        name_of(&t.work)
    )))
}

async fn decide(conductor: String, by_person: bool, a: Map<String, Value>) -> Res<ToolDone> {
    if !by_person {
        bail!("This turn is news from a task, not the user: ask the user, and decide only with their answer.");
    }
    let c = pick(&conductor, a.get("task").unwrap_or(&Value::Null))?;
    let step = asking_of(&c).filter(|_| state_of(&c.id).0 == RunState::Waiting);
    let Some(step) = step else { bail!("\"{}\" isn't waiting for an answer right now.", c.title) };
    let allow = matches!(a.get("allow"), Some(Value::Bool(true))) || a.get("allow") == Some(&json!("true"));
    let answer = words(a.get("answer"), 4000);
    let mut said_ = json!({ "chatId": c.id, "stepId": step.id });
    let say = !answer.is_empty() && !allow;
    match step.kind {
        StepKind::Question if allow && !answer.is_empty() => {
            let answers: Map<String, Value> =
                step.questions.as_deref().unwrap_or_default().iter().map(|q| (q.q.clone(), json!(answer))).collect();
            said_["allow"] = json!(true);
            said_["answers"] = Value::Object(answers);
        }
        StepKind::Question => {
            said_["allow"] = json!(false);
            if !answer.is_empty() {
                said_["say"] = json!(answer);
            }
        }
        StepKind::Plan => {
            said_["allow"] = json!(allow);
            said_["then"] = json!("ask");
            if say {
                said_["say"] = json!(answer);
            }
        }
        _ => {
            said_["allow"] = json!(allow);
            said_["always"] = json!(false);
            if say {
                said_["say"] = json!(answer);
            }
        }
    }
    if !approve(&said_) {
        bail!("\"{}\" isn't waiting for that any more.", c.title);
    }
    Ok(said(if allow {
        format!("Passed on: \"{}\" may go ahead with that one step.", c.title)
    } else {
        let with = if answer.is_empty() { "" } else { ", with what the user wants instead" };
        format!("Passed on: \"{}\" was told no{with}.", c.title)
    }))
}

/// The conductor's tools, for one turn of conversation `conductor` (a turn that is news isn't the person speaking).
pub fn talk_app(conductor: &str, t: &TalkTurn) -> LiveApp {
    let by_person = t.news.as_deref().is_none_or(str::is_empty);
    let starts = Rc::new(Cell::new(0));
    let (c1, t1) = (conductor.to_string(), t.clone());
    let c2 = conductor.to_string();
    let tools = vec![
        tool(
            "tasks_start",
            "Starting a task",
            format!("Starts a background task: a chat of its own, run by {}, that does the work while you keep talking. Give it the task complete: it knows nothing of this conversation. You hear back when it's done, fails, or needs the user; chat_read, chat_send and chat_stop work on it. At most {MAX_STARTS} per turn.", name_of(&t.work)),
            json!({
                "type": "object",
                "properties": {
                    "task": str_param("What to do, completely: what, where, and what to report back."),
                    "title": str_param("A short name for it, two to five words, as the user will hear it."),
                },
                "required": ["task"],
            }),
            Rc::new(move |a, _| Box::pin(start(c1.clone(), t1.clone(), starts.clone(), a))),
        ),
        // (Seeing, reading, telling and stopping the tasks are Archmarshal's own chat tools now, for every kind of
        // chat: chats_list with mine, chat_read, chat_send, chat_stop; own/chats. A task is a chat this one started.)
        tool(
            "tasks_decide",
            "Passing on the user's answer",
            "Passes on the user's answer to a task that waits for them: allows or denies the one step it asks about (never more), or answers its question. Only with what the user said in their own latest message, never on your own.".into(),
            json!({
                "type": "object",
                "properties": {
                    "task": str_param("The task's id or name."),
                    "allow": { "type": "boolean", "description": "true: the user said yes to it. false: they said no." },
                    "answer": str_param("For a question: the user's answer in their words. For a no: what they want instead, if they said."),
                },
                "required": ["task", "allow"],
            }),
            Rc::new(move |a, _| Box::pin(decide(c2.clone(), by_person, a))),
        ),
    ];
    LiveApp {
        id: "tasks".into(),
        name: "Tasks".into(),
        description: "Background tasks of a conversation".into(),
        icon: "bot".into(),
        guide: String::new(),
        built_in: true,
        url: String::new(),
        page: String::new(),
        version: String::new(),
        enabled: true,
        running: true,
        problem: String::new(),
        wants: vec![],
        restart: false,
        examples: vec![],
        grants: Grants { models: false, gmail: false, drive: false, cloud: false },
        launch: None,
        offered_to: None,
        tools: Rc::new(tools),
    }
}
