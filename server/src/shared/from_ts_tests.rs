// Outputs of shared/'s functions compared with what the TypeScript printed for the same input (from_ts.ts.txt was
// run with tsx; from_ts.txt is what it printed): themes, their CSS, a failure put to a chat, a manifest, a view.
use super::protocol::{clean_manifest, clean_view};
use super::tests::{NOf, TestRun, TestState, failure_text};
use super::theme::{app_theme_css, clean_theme, theme_vars};
use serde_json::{Map, Value, json};

#[test]
fn as_the_typescript_printed() {
    let t = clean_theme(
        &json!({ "preset": "dusk", "colors": { "bg": "#123456", "muted": "#a0b0c0" }, "fontSize": "13.5",
        "radius": 7, "density": "roomy", "wallpaper": { "dark": "/api/wallpaper/dark.jpg?v=2", "strength": 70, "blur": 20,
        "fit": "tile", "pos": "top left" }, "brand": "  Mine  ", "tagline": 5 }),
    );
    let vars: Map<String, Value> =
        theme_vars(&t, false).into_iter().map(|(k, v)| (k.to_string(), Value::String(v))).collect();
    let run = TestRun {
        command: "npm test".into(),
        state: TestState::Failed,
        code: Some(Some(2)),
        output: Some("a\r\nb\x1b[31mred\x1b[0m\n```x```\n".into()),
        ..Default::default()
    };
    let manifest = clean_manifest(&json!({ "protocol": "1", "id": "trip", "name": " Trip ", "description": "d",
        "tools": [{ "name": "plan", "description": "Plans", "label": "", "parameters": [], "hidden": true }, { "name": "Bad" }],
        "page": "/x y", "wants": ["models", "x"], "launch": { "cwd": "c", "command": "npm start" }, "examples": ["", " a "] }));
    let view = clean_view(
        &json!({ "title": " A  b ", "text": "", "items": [{ "id": 3, "label": "x" }, { "id": "", "label": "y" }] }),
    );
    let printed = [
        serde_json::to_string(&t).unwrap(),
        serde_json::to_string(&clean_theme(&json!({ "colors": 1 }))).unwrap(),
        app_theme_css(&t),
        serde_json::to_string(&vars).unwrap(),
        failure_text(&run, Some(NOf { n: 1, of: 3 })),
        serde_json::to_string(&manifest).unwrap(),
        serde_json::to_string(&view).unwrap(),
    ]
    .join("\n")
        + "\n";
    let want = include_str!("from_ts.txt").replace("\r\n", "\n");
    for (i, (a, b)) in printed.lines().zip(want.lines()).enumerate() {
        assert_eq!(a, b, "line {i}");
    }
    assert_eq!(printed.lines().count(), want.lines().count());
}
