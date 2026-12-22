// Acting in a window (desktop_act): the permission to click and type is the person's alone. The first action in a
// program is asked with the program named, whatever the chat's mode, and a yes keeps it (perms.rs); the stop key
// (hotkey.rs) and the chat's own Stop end a chain between its actions.
use super::tools::local;
use super::{act, diff, hotkey, list, overlay, perms, plan, state};
use crate::base::*;
use crate::own::ChatAllow;
use crate::own::tools::*;
use crate::refuse;
use crate::shared::types::StrataEffort;

fn stop_words() -> String {
    if hotkey::available() {
        "Ctrl+Alt+S stops it at any moment".to_string()
    } else {
        "the chat's Stop button stops it".to_string()
    }
}

pub fn act_tool() -> OwnTool {
    OwnTool {
        name: "desktop_act",
        label: ["Act in a window", "Acting in a window", "Acted in a window"],
        about: None,
        saying: Some(|_| "Doing that in the window".into()),
        kinds: NOT_CODE,
        risk: Risk::ChangesTheComputer,
        description: "Acts in the window this chat last read (desktop_read): a chain of actions in one call, each pointing at a control by its number from that read. Each action is {node, do}: do is click, double (double-click), right (right-click), drag (to: the control to drop it on, or dx and dy: pixels right and down), move (the mouse there), draw (strokes: see below), toggle, set (with text: the value), type (with text: what to type, replacing the field's), key (with key: a key or keys like \"ctrl+shift+tab\"; no node) or scroll (with amount: lines, 1 down). An action can say what must be true after it — then: a control that must be there, then_gone: one that must be gone, then_value: what the control must say — and the chain stops at the first action that doesn't work or whose expectation doesn't hold. For what shows nothing as text (a drawing canvas, a map), act at a spot: x and y in pixels (click, double, right, move, and drag to to_x, to_y), and draw holds the mouse down along strokes, a list of lines each a list of [x, y] points, drawn straight from point to point (a curve or circle: many points along it, one every few degrees). With node, the spot is in that control, 0, 0 its top left (the canvas: a big area of the read, which says its size as @x,y WxH): use that for drawing, so nothing lands beside it; without node, in the window. Take the places from desktop_read, never from a picture of the screen, which is scaled. In Paint pick the tool and colour by their controls first, then draw with node set to the canvas. When asked to draw in a program, draw in it this way: never make an image with a script instead unless asked. Example: [{\"node\": 5, \"do\": \"type\", \"text\": \"Lamp\", \"then_value\": \"Lamp\"}, {\"node\": 8, \"do\": \"click\", \"then\": 9}]. To clear a text field, type into it by its node (that replaces what's there): never ctrl+a and delete, which delete files when the keyboard is somewhere else; a step that would delete something isn't done unless it says deletes: true. Ctrl+Alt+S (or the chat's Stop) ends a chain at any moment; between actions the window is read again, so you get only what changed. Archmarshal asks the user itself when it must (before the first action in a program, unless the chat is in Bypass): just call it, don't ask first.".into(),
        parameters: json!({
            "type": "object",
            "properties": {
                "actions": {
                    "type": "array",
                    "description": "The actions, in order. At most 20.",
                    "items": {
                        "type": "object",
                        "properties": {
                            "node": { "type": "number", "description": "The control's number from the last desktop_read (all but \"key\" need it)." },
                            "do": { "type": "string", "description": "click, double, right, drag, move, draw, toggle, set, type, key or scroll." },
                            "text": str("For set and type: the value, or what to type."),
                            "key": str("For key: a key or keys, like \"escape\" or \"ctrl+shift+tab\"."),
                            "amount": { "type": "number", "description": "For scroll: lines (1 down, -1 up)." },
                            "to": { "type": "number", "description": "For drag: the number of the control to drop it on." },
                            "x": { "type": "number", "description": "A spot, pixels from the left of node (the canvas), or of the window without node." },
                            "y": { "type": "number", "description": "And from its top." },
                            "to_x": { "type": "number", "description": "For drag at a spot: where it ends." },
                            "to_y": { "type": "number", "description": "The same, from the top." },
                            "strokes": { "type": "array", "description": "For draw: lines, each a list of [x, y] points from the top left of node (the canvas): [[[100, 200], [300, 200], [300, 400]]].", "items": { "type": "array", "items": { "type": "array", "items": { "type": "number" } } } },
                            "dx": { "type": "number", "description": "For drag: pixels to the right. For double and right: from the control's middle." },
                            "dy": { "type": "number", "description": "The same, downwards." },
                            "deletes": { "type": "boolean", "description": "true only when the person asked, in their own words, for something to be deleted, removed or moved, and this step does it. They are asked first." },
                            "then": { "type": "number", "description": "A control's number that must be there after this action, or the chain stops." },
                            "then_gone": { "type": "number", "description": "A control's number that must be gone after this action, or the chain stops." },
                            "then_value": str("What this control must say after the action, or the chain stops."),
                        },
                        "required": ["do"],
                    },
                },
            },
            "required": ["actions"],
        }),
        run: run(|a, ctx| async move {
            let plan = plan::parse(a.get("actions"))?;
            let chat = ctx.chat_id.clone();
            let Some(saved) = state::last_tree(&chat) else {
                refuse!("Read a window first: call desktop_read, then act with the numbers it gave.");
            };
            let Some(win) = list::again(saved.hwnd, saved.pid) else {
                refuse!("The window \"{}\" is gone since the last read; read the one you want.", saved.title);
            };
            if win.exe.is_empty() {
                refuse!("Windows doesn't say which program \"{}\" is (it may run as administrator), so it can't be allowed.", win.title);
            }
            let allowed = perms::allowed(&win.exe);
            let here = local(&ctx);
            let what = plan::summary(&plan, &saved);
            // (Deleting is the person's alone to allow, each time and in every mode, Bypass too.)
            let deletes = plan.iter().any(|a| a.deletes);
            let ask = if deletes {
                let many = saved.nodes.iter().find(|n| re!(r"^\d+ (items?|Elemente?) (selected|ausgewählt)").is_match(&n.name));
                let many = many.map_or(String::new(), |n| format!(" ({})", js::one_line(&n.name).trim()));
                format!("Delete something in \"{}\" ({}){many}: {what}?", win.title, win.exe)
            } else if allowed {
                format!("Act in \"{}\": {}?", win.title, what)
            } else {
                format!(
                    "Let the model click, type and press keys in \"{}\" ({})? It may act in this program from now on, in any chat. First: {}. {}",
                    win.title, win.exe, what, stop_words()
                )
            };
            let asked = ctx.allow != Some(ChatAllow::All);
            let sig = ctx.signal.clone();
            let before = saved.clone();
            let mut p = Proposal::new(ask, async move {
                // (Kept only when the person was asked: Bypass lets it act, and says nothing about later.)
                if !allowed && asked {
                    perms::grant(&win.exe)?;
                }
                hotkey::clear();
                overlay::join(&chat);
                let report = heavy(move || act::chain(&win, &saved, &plan, sig)).await??;
                let mut body = if report.lines.is_empty() { "Nothing was done.".to_string() } else { report.lines.join("\n") };
                match (&report.failed, report.stopped) {
                    (Some(f), _) => body.push_str(&format!("\nStopped: {f}")),
                    (None, true) => body.push_str("\nStopped: the stop key (or the chat's Stop) was pressed."),
                    (None, false) => {}
                }
                body.push('\n');
                body.push_str(&diff::render(&before, &report.tree));
                state::save_tree(&chat, report.tree.clone());
                state::set_effort(&chat, if report.all_good() { Some(StrataEffort::Off) } else { None });
                Ok(OwnResult::text(body))
            });
            // (A program not allowed yet is asked about in Ask first and Auto, and in Bypass allowed with the first
            // action, as everything else is there; one that is follows the
            // chat's mode like the terminals' commands.)
            p.free = if deletes {
                None
            } else {
                Some(if allowed && here { ChatAllow::Edits } else { ChatAllow::All })
            };
            Ok(p.into())
        }),
    }
}
