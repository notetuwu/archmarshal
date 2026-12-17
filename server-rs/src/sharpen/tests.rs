// What Sharpen reads before it rewrites a message: the project's CLAUDE.md and AGENTS.md, its top, the projects and
// folders beside them that the message names, and the paths it names; and how the brief is finished. No model is
// asked (tests/sharpen.test.ts).
use super::folder::{cut, flat, guard_of};
use super::paths::Base;
use super::*;
use crate::code::Scope;
use crate::projects::make_project;
use std::fs;
use std::path::Path;

fn put(file: &Path, text: &str) {
    fs::create_dir_all(file.parent().unwrap()).unwrap();
    fs::write(file, text).unwrap();
}
/// The person's code folder: two projects, and folders beside them that aren't projects.
fn code(base: &Path) -> [String; 5] {
    let code = base.join("code");
    let f = |n: &str| files::text(code.join(n));
    let [app, hub, planner, other, twin] = [f("grace_app"), f("hub"), f("japan"), f("notes"), f("notes-copy")];
    let at = |d: &str, n: &str| Path::new(d).join(n);
    put(&at(&app, "package.json"), r#"{"name":"grace-app","scripts":{"dev":"vite"}}"#);
    put(&at(&app, "CLAUDE.md"), "# Grace app\nAlways run npm run typecheck before saying done.\n");
    put(&at(&app, ".env"), "SECRET=1\n");
    put(&at(&hub, "package.json"), r#"{"name":"hub"}"#);
    put(
        &at(&hub, "CLAUDE.md"),
        "Before changing a view, read docs/ui.md. Apps carry a copy of kit/kit.css as src/kit.css, unchanged.\n",
    );
    put(&at(&hub, "AGENTS.md"), "Commit straight to main.\n");
    put(&at(&hub, "docs/ui.md"), "# UI\n");
    put(&at(&hub, "kit/kit.css"), ":root{}\n");
    put(&at(&planner, "package.json"), r#"{"name":"local-trip-planner"}"#);
    put(&at(&planner, "docs/calendar.md"), "x");
    put(&at(&other, "package.json"), r#"{"name":"notebook-tool"}"#);
    put(&at(&twin, "package.json"), r#"{"name":"notebook-tool"}"#);
    [app, hub, planner, other, twin]
}

#[test]
fn a_folders_facts() {
    let base = tempfile::tempdir().unwrap();
    let [app, ..] = code(base.path());
    let facts = folder_facts(&app, None);
    assert_eq!(
        facts,
        "Folder: grace_app\npackage.json: \"grace-app\"\nScripts: dev\nAt its top: .env, CLAUDE.md, package.json"
    );
    assert!(folder_facts(&app, Some("copy")).starts_with("Folder: copy\n"));
    assert_eq!(folder_facts(&files::text(base.path().join("none")), None), "");
    let empty = base.path().join("empty");
    fs::create_dir(&empty).unwrap();
    assert_eq!(folder_facts(&files::text(&empty), None), "Folder: empty\nIt is empty.");
}

#[test]
fn texts_cut_and_flattened() {
    assert_eq!(cut("short", 10), "short");
    assert_eq!(cut("one two three", 9), "one two\n(…cut)");
    assert_eq!(flat("\u{FEFF}a\r\nb\rc"), "a\nb\nc");
}

#[test]
#[ignore = "needs projects and code"]
fn what_the_message_names() {
    let base = tempfile::tempdir().unwrap();
    let _data = crate::store::testing::folder();
    let [app, hub, planner, _, twin] = code(base.path());
    let p_app = make_project(&app, "grace_app").unwrap();
    let p_hub = make_project(&hub, "hub").unwrap();
    let msg = "Build Grace a supplies page. Reuse components from hub where possible, and look at how the planner shows its calendar.";
    let named = named_places(msg, &app);
    assert!(named.iter().any(|p| p.folder == hub && p.project.as_ref().map(|p| &p.id) == Some(&p_hub.id)));
    assert!(named.iter().any(|p| p.folder == planner && p.project.is_none() && p.said == "planner"));
    assert!(!named.iter().any(|p| p.folder == app));
    assert!(named_places("use the notebook ideas", &app).is_empty());
    assert!(named_places("copy what notes-copy does", &app).iter().any(|p| p.folder == twin));
    assert!(named_places("make it nice, like a centre of sorts", &app).is_empty());

    let told = sharpen_context(msg, &app, Some(&p_app));
    assert!(told.contains("Project: grace_app") && told.contains("Always run npm run typecheck"), "{told}");
    assert!(told.contains(&format!("the project hub at {hub}")), "{told}");
    assert!(told.contains("Apps carry a copy of kit/kit.css as src/kit.css, unchanged."), "{told}");
    assert!(told.contains("Its AGENTS.md:\nCommit straight to main."), "{told}");
    assert!(told.contains("In its docs/: ui.md"), "{told}");
    assert!(told.contains(&format!("the folder japan at {planner} (beside the person's projects)")), "{told}");
    assert!(told.contains("In its docs/: calendar.md"), "{told}");
    assert!(!told.contains("SECRET"));

    let scope = |f: &str, hide: &[&str]| Scope {
        folder: f.into(),
        extras: vec![],
        hide: hide.iter().map(|s| s.to_string()).collect(),
        roots: vec![f.into()],
    };
    let bases = [
        Base { folder: app.clone(), guard: scope(&app, &["**/.env"]) },
        Base { folder: hub.clone(), guard: scope(&hub, &[]) },
    ];
    let paths = named_paths("follow docs/ui.md, copy kit/kit.css, and see ./.env and nothing/here.md", &bases);
    let ui = files::text(Path::new(&hub).join("docs").join("ui.md"));
    let kit = files::text(Path::new(&hub).join("kit").join("kit.css"));
    assert!(paths.iter().any(|p| p.contains(&ui)) && paths.iter().any(|p| p.contains(&kit)), "{paths:?}");
    assert!(!paths.iter().any(|p| p.contains(".env") || p.contains("nothing")), "{paths:?}");
    let said = named_paths(&format!("look in \"{hub}\""), &[]);
    assert!(said.len() == 1 && re!(r"holding .*docs/.*kit/").is_match(&said[0]), "{said:?}");
    assert_eq!(sharpen_context("hello", "", None), "");
    let _ = guard_of(&app, None);
}

#[test]
#[ignore = "needs code (asks_swarm)"]
fn the_brief_as_it_comes_back() {
    let brief = "Add a supplies page to grace_app.\n\n**Steps:**\n1. Read hub/docs/ui.md first, unless there's a reason not to; then say why.\n\n**Constraints:**\n- Local only.\n\n**Done when:**\n- The page shows supplies.\n\n**Open questions:**\n- Which supplies?";
    assert_eq!(finish_brief(brief, "add a supplies page"), brief);
    let swarmed = finish_brief(brief, "add a supplies page, swarm it");
    assert!(swarmed.contains(&format!("- Local only.\n- {WORKER_RULE}\n\n**Done when:**")), "{swarmed}");
    assert_eq!(finish_brief(&swarmed, "swarm it"), swarmed);
    assert_eq!(finish_brief("Here is the sharpened message:\n\n```\nDo it.\n```", "x"), "Do it.");
    assert!(finish_brief("Do it all.", "swarm this").ends_with(&format!("\n\n{WORKER_RULE}")));
    assert_eq!(finish_brief("# Title\n**Goal:** Do it.", "x"), "Do it.");
}
