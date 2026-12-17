// What one tool call of the model does: the tool run (asking first when it must), its step shown, its result kept.
use super::Turn;
use super::action::context_for;
use crate::ai::ToolCall;
use crate::apps::{AskPerson, LiveTool, RunContext};
use crate::base::*;
use crate::chat::{Parts, Say};
use crate::own::wait_for_ok;
use crate::runs::to_page;
use crate::shared::types::{ChatEvent, GoPlace, ModelMessage, ModelRole, Part, Picture, ToolPart, ToolStatus};

/// What's said aloud for a tool the model called without a word first: the tool's own saying, else its label.
fn saying_of(tool: &LiveTool, args: &Map<String, Value>) -> String {
    let own = tool.saying.as_ref().map(|f| f(args)).unwrap_or_default();
    let s = [own.as_str(), tool.label.as_str()].into_iter().find(|s| !s.is_empty()).map(str::to_string);
    let s = s.unwrap_or_else(|| tool.name.replace('_', " "));
    let s = re!(r"[.…\s]+$").replace(&s, "");
    let s = js::trim(&s);
    let mut c = s.chars();
    match c.next() {
        Some(first) => format!("{}{}.", first.to_uppercase(), c.as_str()),
        None => String::new(),
    }
}

/// The tool part of that id, changed; a copy of it as it is then, to send.
fn change(parts: &Parts, id: &str, f: impl FnOnce(&mut ToolPart)) -> Option<ToolPart> {
    let mut parts = parts.borrow_mut();
    let p = parts.iter_mut().rev().find_map(|p| match p {
        Part::Tool(p) if p.id == id => Some(p),
        _ => None,
    })?;
    f(p);
    Some(p.clone())
}
fn tell(send: &Say, p: Option<ToolPart>) {
    if let Some(part) = p {
        send(ChatEvent::Tool { part });
    }
}

/// Runs one call of the model's and keeps its result in the history; the pictures it gave, if any.
pub async fn run_tool_call(t: &Turn, mut call: ToolCall) -> Res<Option<Vec<Picture>>> {
    let (send, save, parts) = (&t.send, &t.save, &t.parts);
    let chat_id = t.chat.borrow().id.clone();
    let mut pictures = None;
    // (A listed tool, called through tools_use or by its own name: from here on it's that tool's call.)
    let given = call.name.clone();
    if call.name == "tools_use"
        && let Some(name) = call.args.get("tool").and_then(Value::as_str).map(str::to_string)
        && t.listed.iter().any(|x| x.name == name)
    {
        let mut args = call.args.get("args").cloned().unwrap_or(Value::Null);
        if let Value::String(s) = &args
            && let Ok(v) = serde_json::from_str::<Value>(s)
        {
            args = v;
        }
        call.name = name;
        call.args = match args {
            Value::Object(m) => m,
            _ => Map::new(),
        };
    }
    let tool = {
        let tools = t.tools.borrow();
        tools
            .iter()
            .find(|x| x.name == call.name)
            .or_else(|| if tools.is_empty() { None } else { t.listed.iter().find(|x| x.name == call.name) })
            .cloned()
    };
    let app = t.apps.iter().find(|a| a.tools.iter().any(|x| x.name == call.name));
    let mut part = ToolPart {
        id: call.id.clone(),
        app: app.map(|a| a.id.clone()).unwrap_or_default(),
        name: call.name.clone(),
        label: tool.as_ref().map(|x| x.label.clone()).filter(|l| !l.is_empty()).unwrap_or_else(|| call.name.clone()),
        status: ToolStatus::Running,
        ..ToolPart::default()
    };
    // In conversation mode the person hears a word before any tool runs: the model's own sentence before it, else
    // one made from the tool ("Opening Finance."), which the page says (voice/Talk.tsx).
    let spoke = parts.borrow().iter().rev().find(|p| p.kind() != "thinking").is_some_and(|p| match p {
        Part::Text { text } => !js::trim(text).is_empty(),
        _ => false,
    });
    if t.talk.is_some()
        && let Some(tool) = &tool
        && !spoke
    {
        part.say = Some(saying_of(tool, &call.args));
    }
    parts.borrow_mut().push(Part::Tool(part.clone()));
    send(ChatEvent::Tool { part });
    let id = call.id.clone();
    let ran: Res<String> = async {
        let Some(tool) = &tool else { bail!("There is no tool called {}.", call.name) };
        // (One of Archmarshal's own tools that changes something asks first: the part waits for Allow or Deny.)
        let ask: AskPerson = {
            let (send, save, parts, signal) = (send.clone(), save.clone(), parts.clone(), t.signal.clone());
            let (chat_id, id) = (chat_id.clone(), id.clone());
            Rc::new(move |question: String| {
                let (send, save, parts, signal) = (send.clone(), save.clone(), parts.clone(), signal.clone());
                let (chat_id, id) = (chat_id.clone(), id.clone());
                Box::pin(async move {
                    tell(&send, change(&parts, &id, |p| {
                        p.status = ToolStatus::Asking;
                        p.ask = Some(question);
                    }));
                    save();
                    let yes = wait_for_ok(&chat_id, &id, Some(&signal)).await;
                    tell(&send, change(&parts, &id, |p| {
                        p.status = ToolStatus::Running;
                        p.ask = None;
                    }));
                    save();
                    Ok(yes)
                })
            })
        };
        let status: Rc<dyn Fn(&str)> = {
            let (send, parts, id) = (send.clone(), parts.clone(), id.clone());
            Rc::new(move |note: &str| tell(&send, change(&parts, &id, |p| p.note = Some(note.to_string()))))
        };
        let context = context_for(&t.chat.borrow(), app, Some(&t.found), t.req.screen.as_ref());
        let ctx = RunContext { context, signal: t.signal.clone(), status, ask: Some(ask) };
        let out = (tool.run)(call.args.clone(), ctx).await?;
        let shots = (!out.pictures.is_empty()).then_some(out.pictures);
        let result = out.result;
        change(parts, &id, |p| {
            p.status = ToolStatus::Done;
            p.note = None;
            if let Some(c) = &result.card {
                p.card = Some(c.clone());
            }
            if let Some(m) = out.made {
                p.made = Some(m);
            }
            if let Some(s) = &shots {
                p.shots = Some(s.clone());
            }
        });
        pictures = shots;
        let mut text = result.text;
        // An app's tool shows its page: only in a turn that is the person's own message (not news of a task, a message
        // from another chat or Keep going), and only to the window that follows this turn (runs, to_page).
        if let Some(open) = result.open
            && let Some(app) = app.filter(|a| !a.page.is_empty() || a.id == "mail")
        {
            let go = ChatEvent::Go { to: GoPlace::App { id: app.id.clone(), target: Some(open) } };
            if t.req.from.is_none() && to_page(&chat_id, go) > 0 {
                text.push_str(&format!("\n({}'s page is shown to the user now, with this.)", app.name));
            }
        }
        Ok(text)
    }
    .await;
    let result = match ran {
        Ok(text) => text,
        Err(e) => {
            if t.signal.aborted() {
                return Err(e);
            }
            change(parts, &id, |p| {
                p.status = ToolStatus::Error;
                p.note = Some(e.message.clone());
            });
            let mut failed = t.failed.borrow_mut();
            let all = failed.values().sum::<i64>() + 1;
            let times = failed.entry(call.name.clone()).or_default();
            *times += 1;
            let again = if *times >= 2 {
                "\nIt failed again. Do not call it another time: tell the user in a sentence what went wrong and what they can do."
            } else {
                ""
            };
            // Still at it: no more tools this turn, so the next thing it writes is the answer.
            if *times >= 3 || all >= 4 {
                t.tools.borrow_mut().clear();
            }
            format!("The tool failed: {}{again}", e.message)
        }
    };
    tell(send, change(parts, &id, |_| {}));
    t.chat.borrow_mut().history.push(ModelMessage {
        role: ModelRole::Tool,
        content: result,
        tool_call_id: Some(call.id),
        tool_name: Some(given),
        ..ModelMessage::default()
    });
    save();
    Ok(pictures)
}
