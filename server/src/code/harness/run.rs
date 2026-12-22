// One turn of a chat in code mode (run_code): checks first, the session to go on with, and the chat's own record of
// what was answered and done.
use super::common::CodeRun;
use super::models::how_of;
use super::processes::NO_SESSION;
use super::reach::reach;
use super::turn::once;
use crate::base::*;
use crate::shared::code::{CodeState, StepKind, StepStatus};
use crate::shared::network::ModelPlace;
use crate::shared::runs::Queued;
use crate::shared::types::{ChatEvent, ModelMessage, ModelRole, Part, QueuedPart};
use std::cell::Cell;

/// For the chat's own record (its title, a later turn without code mode, a session that has to start fresh): the
/// answer since the person's last message, and in a line what was done.
fn record(r: &CodeRun, from: usize, always: bool) {
    let (text, did) = {
        let parts = r.parts.borrow();
        let mine = &parts[from.min(parts.len())..];
        let did: Vec<String> = mine
            .iter()
            .filter_map(|p| match p {
                Part::Code(s)
                    if !matches!(s.kind, StepKind::Read | StepKind::Search)
                        && matches!(s.status, StepStatus::Done | StepStatus::Error) =>
                {
                    Some(s.label.clone())
                }
                _ => None,
            })
            .collect();
        let text: Vec<&str> =
            mine.iter().filter_map(|p| if let Part::Text { text } = p { Some(text.as_str()) } else { None }).collect();
        (js::trim(&text.join("\n\n")).to_string(), did)
    };
    let mut chat = r.chat.borrow_mut();
    if chat.history.last().is_some_and(|m| m.role == ModelRole::User) && (always || !text.is_empty() || !did.is_empty())
    {
        let said = if !text.is_empty() {
            text
        } else if always {
            "(still working)".into()
        } else {
            "(no answer)".into()
        };
        let done = if did.is_empty() {
            String::new()
        } else {
            let more = if did.len() > 30 { "; …" } else { "" };
            format!("\n\n(Done in {}: {}{more})", r.folder, did[..did.len().min(30)].join("; "))
        };
        chat.history.push(ModelMessage {
            role: ModelRole::Assistant,
            content: format!("{said}{done}"),
            ..Default::default()
        });
    }
}

/// One turn of a chat in code mode. The harness goes on in its own session where the chat's last turn ended; when
/// that session is gone it starts fresh, told what was said before.
pub async fn run_code(r: CodeRun) -> Res {
    let from = Rc::new(Cell::new(r.parts.borrow().len()));
    // The model got a message the person sent while it worked: it stands in the answer where that was.
    let picked_up: Rc<dyn Fn(Queued)> = {
        let (r, from) = (r.clone(), from.clone());
        Rc::new(move |q: Queued| {
            record(&r, from.get(), true);
            let images = q.images.clone().filter(|i| !i.is_empty());
            r.parts.borrow_mut().push(Part::Queued(QueuedPart {
                id: q.id.clone(),
                text: q.text.clone(),
                images: images.clone(),
                ..Default::default()
            }));
            (r.send)(ChatEvent::Queued { id: q.id.clone(), text: q.text.clone(), images: images.clone() });
            r.chat.borrow_mut().history.push(ModelMessage {
                role: ModelRole::User,
                content: q.text.clone(),
                images,
                ..Default::default()
            });
            from.set(r.parts.borrow().len());
            if let Some(inbox) = &r.inbox {
                inbox.taken(&q.id);
            }
            (r.save)();
        })
    };
    let out = turn(&r, picked_up).await;
    record(&r, from.get(), false);
    crate::code::tests_run::after_turn(&r.chat.borrow(), &r.folder, &r.parts.borrow(), &r.signal);
    crate::automations::after_turn(&r.chat.borrow(), &r.folder, &r.parts.borrow(), &r.signal);
    out
}

async fn turn(r: &CodeRun, picked_up: Rc<dyn Fn(Queued)>) -> Res {
    let Some(bin) = crate::claude::find_claude() else {
        bail!(
            "Claude Code wasn't found on this computer, and code mode works through it. Install it (claude.com/claude-code), or set CLAUDE_BIN to its path."
        );
    };
    let p = &r.found.provider;
    if how_of(p).is_none() {
        let far = if p.place == ModelPlace::Network {
            " A server that speaks only the OpenAI API can't drive it: code mode speaks Anthropic's API, which Ollama has and this server doesn't."
        } else {
            ""
        };
        bail!(
            "{} can't be used for code mode: it needs a model from your Claude plan, Strata, Ollama (on this computer or another), an Anthropic key or OpenRouter.{far} Pick one of those, or switch Code off.",
            p.name
        );
    }
    if !std::fs::metadata(&r.folder).is_ok_and(|m| m.is_dir()) {
        bail!("The folder {} isn't there (any more). Pick another one for this chat.", r.folder);
    }
    let session = {
        let mut chat = r.chat.borrow_mut();
        let was = chat.code.take();
        let same = was.as_ref().is_some_and(|c| files::resolve(&c.folder) == files::resolve(&r.folder));
        let session = was.as_ref().filter(|_| same).and_then(|c| c.session.clone());
        // (Going on in a copy of the session, from an earlier answer: see CodeState.fork.)
        let keep = session.is_some();
        chat.code = Some(CodeState {
            folder: r.folder.clone(),
            allow: r.allow,
            session: session.clone(),
            fork: was.as_ref().and_then(|c| c.fork.clone()).filter(|_| keep),
            context: was.and_then(|c| c.context).filter(|_| keep),
        });
        session
    };
    (r.save)();
    crate::code::workspace::used_folder(&r.folder);
    reach(&r.found, Some(&r.signal)).await?;
    if r.signal.aborted() {
        bail!("Cancelled");
    }
    match once(r, &bin, session, picked_up.clone()).await {
        Err(e) if e.is(NO_SESSION) => {
            if let Some(code) = r.chat.borrow_mut().code.as_mut() {
                code.session = None;
                code.fork = None;
            }
            let text = "Claude Code no longer had this chat's session, so it started a new one and was given a short record of what was said before.".to_string();
            r.parts.borrow_mut().push(Part::Summary { text: text.clone() });
            (r.send)(ChatEvent::Summary { text });
            once(r, &bin, None, picked_up).await
        }
        out => out,
    }
}
