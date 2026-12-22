// Starting the harness for a turn: pointed at the chat's model, with Archmarshal's own tools, the project's other
// folders and what's kept from the model, in the mode the chat is in, going on with its session.
use super::super::common::CodeRun;
use super::super::compact::temp_file;
use super::super::describe::{SCOPES, scope_key};
use super::super::models::{How, answer_room_of, how_of, point_at};
use super::super::processes::{self, Harness};
use super::super::prompts::{system_for, tools_for};
use crate::base::*;
use crate::code::mcp::{NamedPicture, mcp_for};
use crate::code::{Scope, deny_settings, scope_of};
use crate::shared::code::CodeAllow;

/// What a start of the harness is: its process, and what was made for it (forget lets go of that).
pub struct Launched {
    pub harness: Harness,
    pub forget: Box<dyn FnOnce()>,
    pub scope: Scope,
    pub how: How,
    pub first: bool,
    pub local: bool,
}

/// Starts the harness. `on_picture`: a picture the chat's browser took, for a model that isn't given it with the
/// tool's answer. An error: it couldn't be started.
pub fn launch(r: &CodeRun, bin: &str, resume: Option<&str>, on_picture: Rc<dyn Fn(NamedPicture)>) -> Res<Launched> {
    let (mut env, model_args) = point_at(&r.found);
    let how = how_of(&r.found.provider).ok_or_else(|| fail!("This model can't drive Claude Code."))?;
    let first = matches!(how, How::Plan | How::Anthropic);
    let local = matches!(how, How::Strata | How::Basalt | How::Ollama);
    // Auto ("edits"): with a Claude model, Claude Code's own auto mode, whose safety check runs on Anthropic's
    // servers. Another model can't have that: there the harness's "accept edits" asks about the rest, and that is
    // judged here, by the same rules (code/autocheck).
    let own_auto = r.allow == CodeAllow::Edits && first;
    // Archmarshal's own tools (code/mcp), by an address made for this run: a browser for every chat, the project's
    // other chats for a chat in a project, the loop's for a chat in Keep going. (Only Anthropic's own servers are
    // known to pass a picture on that stands in a tool's answer: Strata drops it there, while its model reads pictures
    // in a message. For the others the browser's pictures are given to the model as a message of the app's own,
    // queued just before the tool answers so that it arrives with the answer.)
    let chat = r.chat.borrow();
    let lean = (local && chat.r#loop.is_none()).then(|| r.text.clone());
    // (A model on this computer is asked through Archmarshal, which leaves its thinking of long ago out: mcp/pass.rs.)
    let model_at = env.get("ANTHROPIC_BASE_URL").filter(|_| local).cloned();
    let apart = if first { None } else { Some(on_picture) };
    let mcp = mcp_for(&chat.id, r.research.clone(), apart, lean, model_at.clone());
    if let (Some(m), Some(_)) = (&mcp, &model_at) {
        env.insert("ANTHROPIC_BASE_URL".into(), format!("{}/model", m.url));
    }
    // A project's other folders are the harness's too, and what's kept from the model is refused by its own rules.
    let scope = scope_of(&chat, &r.folder);
    let deny = deny_settings(&scope);
    SCOPES.with_borrow_mut(|s| s.insert(scope_key(&r.folder), scope.clone()));
    let mut temp: Vec<String> = vec![];
    let forget_now = |temp: &[String], mcp: &Option<crate::code::mcp::McpAddress>| {
        if let Some(m) = mcp {
            (m.done)();
        }
        for f in temp {
            let _ = std::fs::remove_file(f);
        }
    };
    let mode = match r.allow {
        CodeAllow::All => "bypassPermissions",
        _ if own_auto => "auto",
        CodeAllow::Edits => "acceptEdits",
        CodeAllow::Plan => "plan",
        _ => "default",
    };
    let mut args: Vec<String> = [
        "-p",
        "--input-format",
        "stream-json",
        "--output-format",
        "stream-json",
        "--verbose",
        "--include-partial-messages",
        "--strict-mcp-config",
        "--replay-user-messages",
        // (Keep going: the harness asks about everything but reading, and what's usual work is decided here,
        // code/policy. Its own "accept edits" would also let through edits in the project's other folders, which
        // aren't the chat's copy.)
        "--permission-prompt-tool",
        "stdio",
        "--permission-mode",
        mode,
        // (Searching the web is done by Anthropic's servers: only they have it. And in plan mode the harness only
        // starts helpers after a safety check that its own service does: without it every helper is refused.)
        "--tools",
    ]
    .map(String::from)
    .to_vec();
    args.push(tools_for(r.allow, first, local));
    args.push("--append-system-prompt".into());
    args.push(system_for(&chat, r.allow, mcp.is_some(), local, &scope, answer_room_of(&r.found.provider)));
    args.extend(model_args);
    let made = (|| -> Res {
        if let Some(m) = &mcp {
            let f = temp_file("mcp", &json!({ "mcpServers": { "archmarshal": { "type": "http", "url": m.url } } }))?;
            temp.push(f.clone());
            args.extend(["--mcp-config".into(), f]);
        }
        for e in &scope.extras {
            args.extend(["--add-dir".into(), e.path.clone()]);
        }
        if let Some(d) = &deny {
            let f = temp_file("settings", d)?;
            temp.push(f.clone());
            args.extend(["--settings".into(), f]);
        }
        Ok(())
    })();
    if let Some(resume) = resume {
        args.extend(["--resume".into(), resume.into()]);
        // (A copy of the session, cut after an earlier answer: an earlier message sent anew, a chat continued in a
        // new one.)
        if let Some(fork) = chat.code.as_ref().and_then(|c| c.fork.as_ref()) {
            args.push("--fork-session".into());
            if let Some(at) = fork.at.as_ref().filter(|a| !a.is_empty()) {
                args.extend(["--resume-session-at".into(), at.clone()]);
            }
        }
    }
    drop(chat);
    match made.and_then(|()| processes::start(bin, &args, &r.folder, &env)) {
        Ok(harness) => {
            Ok(Launched { harness, forget: Box::new(move || forget_now(&temp, &mcp)), scope, how, first, local })
        }
        Err(e) => {
            forget_now(&temp, &mcp);
            bail!("Claude Code couldn't be started: {}", e.message)
        }
    }
}
