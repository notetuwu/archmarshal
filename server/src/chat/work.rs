// The work of a turn between opening its chat and closing its answer: a long chat summed up first, then the rounds,
// deep research or code mode's harness.
use super::context::{compact_chat, context_use};
use super::prompt::{Offered, system_for};
use super::rounds::run_rounds;
use super::{Turn, tool_defs};
use crate::base::*;
use crate::code::harness::{CodeRun, run_code};
use crate::research::{Run, run_research};
use crate::runs::Inbox;
use crate::shared::types::{ChatEvent, Part, ProviderKind};
use crate::store::read_settings;

/// The turn's work, between opening the chat and closing the answer.
pub async fn work(t: &Turn, text: String, inbox: Option<Rc<Inbox>>) -> Res {
    let (chat, found, req) = (&t.chat, &t.found, &t.req);
    // (A test's way to make a turn go wrong as a bug would.)
    #[cfg(test)]
    if req.text == "(panic, please)" {
        sleep(150).await;
        panic!("a test's panic");
    }
    // Too long for the model by now: the older messages are summarized first (keeping the last exchange, or when even
    // that is too much, only the message just sent).
    let tools_len = {
        let defs = tool_defs(&t.tools.borrow());
        let listed: Vec<Value> = defs
            .iter()
            .map(|d| json!({ "name": d.name, "description": d.description, "parameters": d.parameters }))
            .collect();
        js::len(&js::json(&listed))
    };
    let system_len = if req.code.is_some() {
        0
    } else {
        let o = Offered { apps: &t.apps, usable: &t.usable, kept: &t.kept };
        js::len(&system_for(&chat.borrow(), t.talk.as_ref(), &o, ""))
    };
    let base = ((tools_len + system_len) as f64 / 3.5).ceil() as i64;
    let num_ctx = read_settings().ai.num_ctx;
    if req.code.is_none() && found.provider.kind == ProviderKind::Ollama && base + 3000 > num_ctx {
        (t.send)(ChatEvent::Notice {
            text: format!(
                "The tools alone take about {}k tokens, and Ollama reads {}k at most: it may miss some of them. Raise the context in Settings → Local models, or switch Agent off.",
                js::num((base as f64 / 1000.0).round()),
                js::num((num_ctx as f64 / 1000.0).round())
            ),
        });
    }
    // (One summed up in the background after the last turn, ready or nearly: waited for and taken, not made again.)
    if req.code.is_none() && super::later::take(chat).await {
        let text = chat.borrow().summary.clone().unwrap_or_default();
        t.parts.borrow_mut().push(Part::Summary { text: text.clone() });
        (t.send)(ChatEvent::Summary { text });
        (t.save)();
    }
    for keep in [2, 1] {
        let using = context_use(&chat.borrow(), &found.provider, t.talk.as_ref().and_then(|t| t.most), Some(base));
        if using.used <= using.budget {
            break;
        }
        if compact_chat(chat, found, &t.signal, Some(keep)).await? {
            let text = chat.borrow().summary.clone().unwrap_or_default();
            t.parts.borrow_mut().push(Part::Summary { text: text.clone() });
            (t.send)(ChatEvent::Summary { text });
            (t.save)();
        }
    }
    let research = {
        let base = Run {
            chat: chat.clone(),
            question: String::new(),
            found: found.clone(),
            signal: t.signal.clone(),
            send: t.send.clone(),
            save: t.save.clone(),
            parts: t.parts.clone(),
            grow: t.grow.clone(),
            project: None,
        };
        move |question: String, project: Option<String>| Run { question, project, ..base.clone() }
    };
    // Deep research: the question is researched on the web and answered with a report (research/), not by the
    // model and its tools. Code mode: the harness works in the chat's folder with this model behind it
    // (code/harness), its steps as parts.
    if let Some(code) = &req.code {
        let folder = chat
            .borrow()
            .code
            .as_ref()
            .map(|c| c.folder.clone())
            .filter(|f| !f.is_empty() && std::path::Path::new(f).exists());
        // (Deep research in a folder: the model looks at the project first, then has it researched.)
        let asks: Option<crate::code::mcp::AskWeb> = (req.research && chat.borrow().r#loop.is_none()).then(|| {
            let make = Rc::new(research);
            let ask: crate::code::mcp::AskWeb = Rc::new(move |question: String, project: String| {
                let run = make(question, Some(project));
                Box::pin(run_research(run))
            });
            ask
        });
        run_code(CodeRun {
            inbox,
            chat: chat.clone(),
            text,
            folder: folder.unwrap_or_else(|| code.folder.clone()),
            allow: code.allow,
            found: found.clone(),
            signal: t.signal.clone(),
            send: t.send.clone(),
            save: t.save.clone(),
            parts: t.parts.clone(),
            grow: t.grow.clone(),
            research: asks,
        })
        .await
    } else if req.research {
        run_research(research(req.text.clone(), None)).await.map(|_| ())
    } else {
        let done = run_rounds(t).await;
        let id = t.chat.borrow().id.clone();
        // (Getting full: summed up now, while the person reads, not when they send the next message. Conversation
        // mode does its own, ahead.rs.)
        if req.talk.is_none() {
            super::later::after_turn(&id, found, base);
        }
        done
    }
}
