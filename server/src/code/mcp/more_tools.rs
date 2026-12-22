// More of the browser's tools (the keyboard and the mouse held down: code/browser/keys.rs), and which of Archmarshal's
// own tools a model on this computer is given in a code chat.
use super::common::str_arg as s;
use crate::base::*;

pub fn hands_tools() -> Vec<Value> {
    let px = |what: &str| json!({ "type": "number", "description": what });
    vec![
        json!({
            "name": "browser_key",
            "description": "Presses keys on the open page, as a person at the keyboard would: to play a game, walk through a scene, or use a shortcut. Several keys are pressed one after another; with hold they are all held down together for that many milliseconds. Keys: a letter, a digit, ArrowUp, ArrowDown, ArrowLeft, ArrowRight, Space, Enter, Escape, Tab, Backspace, Delete, Shift, Control, Alt. Example: {\"keys\": \"ArrowRight ArrowRight Space\"} or {\"keys\": \"w\", \"hold\": 1500}. Take a picture afterwards to see what it did.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "keys": s("The keys, with spaces between them."),
                    "hold": px("Hold them all down together for this many milliseconds (10000 at most), then let go."),
                },
                "required": ["keys"],
            },
        }),
        json!({
            "name": "browser_drag",
            "description": "Drags with the mouse on the open page from one spot to another (to turn a 3D view, move a map, drag a card, draw), or turns the mouse wheel at a spot (to zoom). Spots are in pixels of the window, from its top left (it is 1280×800 unless you changed it). Example: {\"x\": 640, \"y\": 400, \"to_x\": 900, \"to_y\": 400} or {\"x\": 640, \"y\": 400, \"wheel\": -300} (less than 0 zooms in where the wheel zooms). Take a picture afterwards to see what it did.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "x": px("Where the drag starts (or the wheel turns): pixels from the window's left."),
                    "y": px("Pixels from the window's top."),
                    "to_x": px("Where the drag ends."),
                    "to_y": px("Where the drag ends."),
                    "right": { "type": "boolean", "description": "true: drag with the right button." },
                    "wheel": px("Instead of dragging: turn the wheel this far at x, y."),
                },
                "required": ["x", "y"],
            },
        }),
    ]
}

/// Archmarshal's own tools by what they are about, each with the words in a message that speak of it.
const ABOUT: &[(&str, &str)] = &[
    (
        r"^apps?_",
        r"catalog|\bapps?\b.{0,30}\b(list|start|stop|restart|remove|add|running)|\b(start|stop|restart|remove|add|list|which)\b.{0,20}\bapps?\b",
    ),
    (r"^chats?_", r"\b(chats?|workers?|conversations?)\b"),
    (r"^projects?_", r"\bprojects?\b"),
    (
        r"^(models?_|strata_|ollama_)",
        r"\b(strata|ollama)\b|\b(list|which|switch|start|stop|change|load)\b.{0,40}\bmodels?\b",
    ),
    (r"^search_engine_", r"\b(search engine|web search|searxng|docker)\b"),
    (r"^(settings?_|download_part)", r"\b(settings?|theme|voices?|language server|lsp|download)\b"),
    (r"^skills?_", r"\bskills?\b"),
    (r"^terminals?_", r"\b(terminals?|ssh|shell)\b"),
    (r"^tests_", r"\btests?\b"),
    (r"^changes_review", r"\breview"),
    (
        r"^automations?_",
        r"\bautomat|\b(after|on|with) (each|every|a|the) (build|turn|command|change)\b|\b(every|each) (day|hour|night|morning|\d+ minutes)\b|\bwhenever\b",
    ),
    (
        r"^go_to",
        r"\b(go to|take me|bring me)\b|\b(open|show me)\b.{0,30}\b(settings?|chat|project|mail|search|terminal)\b",
    ),
];

/// A model on this computer in a code chat gets only those of Archmarshal's own tools (its apps, settings, skills,
/// terminals, models, chats: 45 of them) that the person's message speaks of. Measured on 2026-12-18: with all of
/// them, 71 tools and 68,000 characters of them came before every question, most of it about things a code chat is
/// rarely asked for; a small model reads all of it and chooses among all of it at every step.
pub fn lean(own: Vec<Value>, asked: &str) -> Vec<Value> {
    let asked = asked.to_lowercase();
    let wanted = |name: &str| {
        let about = ABOUT.iter().find(|(names, _)| regex::Regex::new(names).is_ok_and(|r| r.is_match(name)));
        // (One that's about nothing listed here stays.)
        about.is_none_or(|(_, words)| regex::Regex::new(words).is_ok_and(|r| r.is_match(&asked)))
    };
    own.into_iter().filter(|t| t["name"].as_str().is_some_and(wanted)).collect()
}
