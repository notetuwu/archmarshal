// Skills here, without GitHub: reading and checking a SKILL.md, the list, a skill's files, switching, a chat's skill.
use super::installed::skill_dir;
use super::state::{parse_source, read_state};
use super::*;
use std::fs;

const DESC: &str = "How to build an app for Archmarshal: copy kit/kit.css unchanged and follow docs/ui.md. Use when building or styling an Archmarshal app.";

#[test]
fn reads_front_matter() {
    let f = read_skill_file("\u{FEFF}---\r\nname: tidy\r\ndescription: >\r\n  Sorts the\r\n   notes.\r\nlicense: 'MIT'\r\n---\r\nDo it.\r\n").unwrap();
    assert_eq!(
        (f.name.as_str(), f.description.as_str(), f.license.as_str(), f.body.as_str()),
        ("tidy", "Sorts the notes.", "MIT", "Do it.")
    );
    let q = read_skill_file("---\nname: \"a \\\"b\\\"\"\n---\n").unwrap();
    assert_eq!((q.name.as_str(), q.body.as_str()), ("a \"b\"", ""));
    assert_eq!(read_skill_file("no front matter").unwrap().body, "no front matter");
}
#[test]
fn checks_a_chat_written_skill() {
    let ok = |t: &str| check_skill_file(t);
    assert!(
        ok(&format!("---\nname: a\ndescription: {DESC}\n---\nDo it.\n")).iter().any(|w| w.contains("double quotes"))
    );
    assert!(ok(&format!("---\nname: a\ndescription: \"{DESC}\"\n---\nDo it.\n")).is_empty());
    assert!(ok("---\nname: Archmarshal Apps\ndescription: x\n---\nDo.").iter().any(|w| w.contains("kebab-case")));
    assert!(ok("---\nname: a--b\ndescription: x\n---\nDo.").iter().any(|w| w.contains("two in a row")));
    assert!(ok("---\nname: a\ndescription: Use for <apps>.\n---\nDo.").iter().any(|w| w.contains("angle brackets")));
    let long = format!("---\nname: a\ndescription: {}\n---\nDo.", "x".repeat(1100));
    assert!(ok(&long).iter().any(|w| w.contains("1100 characters long; at most 1024")));
    assert!(ok("---\nname: a\ndescription: x\nauthor: me\n---\nDo.").iter().any(|w| w.contains("author")));
    assert!(ok("---\nname: a\ndescription: \"x\"\n---\n").iter().any(|w| w.contains("no instructions")));
    assert_eq!(
        ok("hello")[0],
        "It has no front matter: it must start with a line ---, then name: and description: lines, then a line ---."
    );
    assert!(ok("---\nname: a\ndescription:\n---\nDo.").iter().any(|w| w.contains("no description")));
}
#[test]
fn reads_sources() {
    assert_eq!(parse_source(" https://github.com/Some-One/skills.git "), Some(("Some-One".into(), "skills".into())));
    assert_eq!(parse_source("a/b/tree/main"), Some(("a".into(), "b".into())));
    // (As the TypeScript has it: ".git" before a slash stays part of the name.)
    assert_eq!(parse_source("a/b.git/"), Some(("a".into(), "b.git".into())));
    assert_eq!(parse_source("a/b/c"), None);
    assert_eq!(parse_source("nope"), None);
}
#[test]
fn skills_here() {
    let data = crate::store::testing::folder();
    assert!(installed_skills().is_empty());
    let d = data.path().join("skills").join("tidy-notes");
    fs::create_dir_all(d.join("ref")).unwrap();
    fs::write(d.join("SKILL.md"), "---\nname: tidy-notes\ndescription: Sort the notes by date.\n---\nSort them.\n")
        .unwrap();
    fs::write(d.join("ref/a.md"), "more").unwrap();
    fs::write(d.join("run.py"), "print(1)").unwrap();
    fs::write(d.join("font.ttf"), b"\x00\x01").unwrap();
    let list = installed_skills();
    assert_eq!(list.len(), 1);
    let s = &list[0];
    assert_eq!(
        (s.id.as_str(), s.enabled, s.files, s.scripts, s.source.as_str(), s.by_chat),
        ("tidy-notes", true, 4, true, "", None)
    );
    let t = skill_text("tidy-notes").unwrap();
    assert_eq!(t.text, "Sort them.");
    assert!(t.files.contains(&"ref/a.md".to_string()) && !t.files.contains(&"SKILL.md".to_string()));
    assert_eq!(skill_file("tidy-notes", "ref/a.md").as_deref(), Some("more"));
    assert_eq!(skill_file("tidy-notes", "font.ttf"), None);
    assert_eq!(skill_file("tidy-notes", "../tidy-notes/../x"), None);
    assert!(skill_dir("..").is_none() && skill_text("nope").is_none());
    assert_eq!(skill_files("tidy-notes").unwrap().len(), 3);
    switch_skill("tidy-notes", false).unwrap();
    assert!(!installed_skills()[0].enabled && read_state().off == ["tidy-notes"]);
    switch_skill("tidy-notes", true).unwrap();
    assert!(installed_skills()[0].enabled);
    assert_eq!(switch_skill("nope", true).unwrap_err().message, "No such skill.");
}
#[test]
fn a_chat_writes_one() {
    let data = crate::store::testing::folder();
    let md = format!("---\nname: archmarshal-apps\ndescription: \"{DESC}\"\n---\nDo it.\n");
    let files = vec![("ref/one.md".to_string(), "one".to_string())];
    let s = write_chat_skill("archmarshal-apps", &md, &files, "chat-1").unwrap();
    assert_eq!((s.by_chat, s.enabled, s.source.as_str(), s.files), (Some(true), true, "", 2));
    let bad = vec![("../../x.md".to_string(), "x".to_string())];
    let e = write_chat_skill("archmarshal-apps", &md, &bad, "chat-1").unwrap_err();
    assert!(e.message.contains("inside the skill's folder") || e.message.contains("outside the skill's folder"));
    assert!(!data.path().join("x.md").exists() && !data.path().join("skills/archmarshal-apps.writing").exists());
    assert_eq!(skill_file("archmarshal-apps", "ref/one.md").as_deref(), Some("one"));
    assert_eq!(write_chat_skill("Bad Name", &md, &[], "c").unwrap_err().message, "No such skill name.");
}
