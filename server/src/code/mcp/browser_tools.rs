// The browser's tools as the model is told of them (the calls are in own_calls.rs, the browser in code/browser).
// Written for a small local model: when to use it, and one call as an example.
use super::common::str_arg as s;
use crate::base::*;

pub fn browser_tools() -> Vec<Value> {
    vec![
        json!({
            "name": "browser_open",
            "description": "Opens a page in your own browser (no window; only pages on this computer) and waits until it has loaded. Answers with the page's title, how it loaded, and the errors of its console. Use it to look at what you built, after starting its server. Example: {\"url\": \"http://localhost:5173\"}. A file works too: {\"url\": \"index.html\"}.",
            "inputSchema": {
                "type": "object",
                "properties": { "url": s("The address (http://localhost:PORT/…), or the path of a file in your folder.") },
                "required": ["url"],
            },
        }),
        json!({
            "name": "browser_screenshot",
            "description": "Takes a picture of the open page as it is now, for you to look at: check the layout, the colours, whether anything overlaps or is missing. It also answers with what was measured on the page (sizes, colours, text that is cut off, too faint or wider than the window). Take one after every change you want to see. Example: {} for what shows in the window, {\"full\": true} for the whole page.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "full": {
                        "type": "boolean",
                        "description": "true: the whole page from top to bottom, not only what shows in the window.",
                    },
                },
            },
        }),
        json!({
            "name": "browser_click",
            "description": "Clicks something on the open page, as a person would: by the words written on it, or by a CSS selector. Answers with what was clicked and what happened (a new page, new errors). Example: {\"text\": \"Add item\"} or {\"selector\": \"#save\"}.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "text": s("The words on the button or link to click."),
                    "selector": s("A CSS selector, when the words aren't enough to tell it apart."),
                },
            },
        }),
        json!({
            "name": "browser_type",
            "description": "Types text into a field of the open page, in place of what was in it (in a drop-down it picks that choice). Example: {\"selector\": \"#name\", \"text\": \"Lamp\", \"enter\": true}. The field's label or placeholder works as the selector too: {\"selector\": \"Email\", \"text\": \"a@b.c\"}.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "selector": s("The field: a CSS selector, or its label or placeholder."),
                    "text": s("What to type."),
                    "enter": { "type": "boolean", "description": "true: press Enter afterwards (sends a form)." },
                },
                "required": ["selector", "text"],
            },
        }),
        json!({
            "name": "browser_scroll",
            "description": "Scrolls the open page. Example: {\"to\": \"bottom\"}, {\"to\": \"top\"}, {\"to\": \"800\"} (pixels from the top) or {\"to\": \"#prices\"} (until that part shows).",
            "inputSchema": {
                "type": "object",
                "properties": { "to": s("\"top\", \"bottom\", a number of pixels from the top, or a CSS selector.") },
                "required": ["to"],
            },
        }),
        json!({
            "name": "browser_text",
            "description": "Reads what is written on the open page (headings, links, buttons and fields marked), without a picture. Use it to check content or to find what can be clicked. Example: {}.",
            "inputSchema": { "type": "object", "properties": {} },
        }),
        json!({
            "name": "browser_console",
            "description": "The errors in the open page's console and the requests that failed, since the page opened, and the last lines the page itself wrote there (console.log): so your page can tell you a value you can't see in a picture. Use it after clicking through the page to see whether anything broke. Example: {}.",
            "inputSchema": { "type": "object", "properties": {} },
        }),
        json!({
            "name": "browser_viewport",
            "description": "Changes the size of the browser's window, to see the page as a phone or a small screen shows it (it starts at 1280×800). Example: {\"width\": 390, \"height\": 844} for a phone; then take a picture.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "width": { "type": "number", "description": "Pixels wide." },
                    "height": { "type": "number", "description": "Pixels high." },
                },
                "required": ["width", "height"],
            },
        }),
        json!({
            "name": "browser_inspect",
            "description": "Answers exactly how something on the open page looks, without a picture: the styles the browser worked out (colours, opacity, blur, filters, overflow, z-index, sizes) and the box of what a CSS selector names, or, given a spot, the colour the window shows there and what lies at it, topmost first. Use it to check a colour, a blur or what covers what, instead of reading a picture's pixels yourself. Example: {\"selector\": \"dialog.settings\"}, {\"selector\": \"dialog::backdrop\"}, {\"x\": 640, \"y\": 400}, or {\"selector\": \":root\", \"props\": [\"--bg\"]} for a CSS variable.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "selector": s("A CSS selector; a pseudo-element works too (dialog::backdrop)."),
                    "x": { "type": "number", "description": "Pixels from the window's left (with y: the spot to look at)." },
                    "y": { "type": "number", "description": "Pixels from the window's top." },
                    "props": {
                        "type": "array",
                        "items": { "type": "string" },
                        "description": "More CSS properties or variables to report (\"--accent\", \"line-height\").",
                    },
                },
            },
        }),
    ]
}
