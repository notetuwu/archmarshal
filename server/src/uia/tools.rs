// The desktop tools that only look: a window as text (desktop_read) and the open windows (desktop_windows); acting
// is in tools_act.rs. After a routine step the next round is told not to think (state.rs), and after one that failed
// or surprised it thinks as the settings say — speed for the usual, thought for the odd.
use super::open::open_tool;
use super::point::point_tool;
use super::tools_act::act_tool;
use super::window_tool::window_tool;
use super::{com, diff, hotkey, list, overlay, state, text};
use crate::base::*;
use crate::own::tools::*;
use crate::own::{ChatAllow, OwnContext};
use crate::shared::types::StrataEffort;

pub fn tools() -> Vec<OwnTool> {
    vec![read_tool(), act_tool(), windows_tool(), open_tool(), point_tool(), window_tool()]
}

pub fn local(ctx: &OwnContext) -> bool {
    ctx.model.as_ref().is_some_and(|m| m.local)
}

fn read_tool() -> OwnTool {
    OwnTool {
        name: "desktop_read",
        label: ["Read a window", "Reading a window", "Read a window"],
        about: None,
        saying: None,
        kinds: NOT_CODE,
        risk: Risk::ChangesTheComputer,
        description: "Reads what's in a window on the person's desktop as text — its buttons, fields, tabs and labels with their numbers — without a picture. Use it to see what's on screen before acting (desktop_act), or to answer what's in an app. The answer lists the window's controls, each with its number: [3] button \"OK\". Pass window: the title (or part of it) to read a named window; without it, the window in front. A second read of the same window carries only what changed since the last one. all: true shows controls out of sight too; full: true shows the whole tree instead of the diff. Archmarshal asks the user itself when it must: just call it, don't ask first. When a window shows nothing as text (a game, a drawing canvas, a remote desktop), use a picture of the screen instead (screen_look).".into(),
        parameters: json!({
            "type": "object",
            "properties": {
                "window": str("The window's title, or part of it. Left out: the window in front."),
                "all": { "type": "boolean", "description": "true: controls out of sight too (a collapsed panel's), in case you need them." },
                "places": { "type": "boolean", "description": "true: the whole tree with each control's place and size in pixels (@x,y WxH), for dragging and arranging." },
                "full": { "type": "boolean", "description": "true: the whole tree, not only what changed since the last read of this window." },
            },
        }),
        run: run(|a, ctx| async move {
            let all = a.get("all").and_then(Value::as_bool).unwrap_or(false);
            let full = a.get("full").and_then(Value::as_bool).unwrap_or(false);
            let places = a.get("places").and_then(Value::as_bool).unwrap_or(false);
            let title = a.get("window").and_then(Value::as_str).unwrap_or("").to_string();
            let win = if title.is_empty() { list::front()? } else { list::find(&title)? };
            let chat = ctx.chat_id.clone();
            // (Taken before the first action, so its question says rightly whether the key is there.)
            hotkey::start();
            let here = local(&ctx);
            let away = if here { "" } else { " The model isn't on this computer, so the text is sent to it." };
            let mut p = Proposal::new(format!("Read \"{}\" ({}) as text and show it to the model?{}", win.title, win.exe, away), async move {
                overlay::join(&chat);
                let mut walked = heavy(move || com::tree(&win, all)).await??;
                if walked.nodes.is_empty() {
                    return Ok(OwnResult::text(format!(
                        "\"{}\" shows nothing as text (no controls at all). It's probably a game, a canvas or a remote desktop: use a picture of the screen (screen_look) for it.",
                        walked.title
                    )));
                }
                let prev = state::last_tree(&chat);
                let same = prev.as_ref().is_some_and(|p| p.same_window(&walked));
                if let Some(p) = prev.as_ref().filter(|_| same) {
                    walked.keep_numbers(p);
                }
                let body = if full || places || !same {
                    text::render(&walked, places)
                } else {
                    diff::render(prev.as_ref().unwrap(), &walked)
                };
                state::save_tree(&chat, walked);
                state::set_effort(&chat, Some(StrataEffort::Off));
                Ok(OwnResult::text(body))
            });
            p.free = Some(if here { ChatAllow::Edits } else { ChatAllow::All });
            Ok(p.into())
        }),
    }
}

fn windows_tool() -> OwnTool {
    OwnTool {
        name: "desktop_windows",
        label: ["List the windows", "Listing the windows", "Listed the windows"],
        about: None,
        saying: None,
        kinds: NOT_CODE,
        risk: Risk::ChangesTheComputer,
        description: "Lists the windows open on the person's desktop (their titles and programs), the ones on top first. Use it to find the window to read (desktop_read) when the person doesn't name it. Example: {}.".into(),
        parameters: json!({ "type": "object", "properties": {} }),
        run: run(|_a, ctx| async move {
            let here = local(&ctx);
            let chat = ctx.chat_id.clone();
            let away = if here { "" } else { " The model isn't on this computer, so the list is sent to it." };
            let mut p = Proposal::new(format!("Show the model the windows open on the desktop?{away}"), async move {
                let all = list::open()?;
                state::set_effort(&chat, Some(StrataEffort::Off));
                if all.is_empty() {
                    return Ok(OwnResult::text("No windows are open."));
                }
                let mut out = vec![format!("{} windows:", all.len())];
                for (i, w) in all.iter().take(30).enumerate() {
                    out.push(format!(
                        "{}. \"{}\" — {} (pid {}){}",
                        i + 1,
                        w.title,
                        w.exe,
                        w.pid,
                        if w.foreground { ", in front" } else { "" }
                    ));
                }
                Ok(OwnResult::text(out.join("\n")))
            });
            p.free = Some(if here { ChatAllow::Edits } else { ChatAllow::All });
            Ok(p.into())
        }),
    }
}
