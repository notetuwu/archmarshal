// The snippets' own parts: JSON with comments, what counts as a snippet, the zip reader, a folder's files, the state.
use super::common::{clean, mb};
use super::jsonc::parse_jsonc;
use super::read_pack::{flatten, read_pack};
use crate::base::*;
use std::io::Write;

#[test]
fn reads_json_as_vs_code_writes_it() {
    let v = parse_jsonc("\u{FEFF}{\n // a note\n \"a\": \"x // not a note\", /* more */\n \"b\": [1, 2,],\n}").unwrap();
    assert_eq!(v, json!({ "a": "x // not a note", "b": [1, 2] }));
    assert!(parse_jsonc("{\"a\": }").is_err());
}

#[test]
fn keeps_only_snippets() {
    let raw = json!({
        "ok": { "prefix": "p", "body": ["a", "b"], "description": "d", "scope": " " },
        "no prefix": { "body": "x" },
        "bad": { "prefix": 3, "body": "x" },
    });
    let loose = clean(&raw, false).unwrap();
    assert_eq!(
        Value::Object(loose),
        json!({ "ok": { "prefix": "p", "body": ["a", "b"], "description": "d" }, "no prefix": { "prefix": "", "body": "x" } })
    );
    assert_eq!(
        clean(&raw, true).unwrap_err().message,
        "The snippet \"no prefix\" needs a prefix (what's typed) and a body (what's put in)."
    );
    assert_eq!(clean(&json!([]), false).unwrap_err().status, Some(400));
    let grouped =
        flatten(json!({ ".source.go": { "f": { "prefix": "f", "body": "x" } }, "g": { "prefix": "g", "body": "y" } }));
    assert_eq!(grouped, json!({ "f": { "prefix": "f", "body": "x" }, "g": { "prefix": "g", "body": "y" } }));
    assert_eq!(
        (mb(262144), mb(10 * 1024 * 1024), mb(25 * 1024 * 1024)),
        ("0.3 MB".into(), "10 MB".into(), "25 MB".into())
    );
}

fn vsix(files: &[(&str, &str)]) -> Vec<u8> {
    let mut w = ::zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    for (name, text) in files {
        w.start_file(*name, ::zip::write::SimpleFileOptions::default()).unwrap();
        w.write_all(text.as_bytes()).unwrap();
    }
    w.finish().unwrap().into_inner()
}

#[test]
fn reads_a_pack() {
    let pkg = r#"{ "contributes": { "snippets": [
        { "language": ["Go", "bad lang"], "path": "./snippets/go.json" },
        { "language": "gomod", "path": "snippets\\go.json" },
        { "language": "x", "path": "../../outside.json" },
        { "language": "y", "path": "snippets/none.json" } ] } }"#;
    let go =
        r#"{ ".source.go": { "for": { "prefix": "for", "body": "for {}" } }, "empty": { "prefix": [], "body": "" } }"#;
    let pack = vsix(&[("extension/package.json", pkg), ("extension/snippets/go.json", go)]);
    let (files, counts, total) = read_pack(&pack).unwrap();
    assert_eq!((files.len(), counts, total), (1, vec![1], 1));
    assert_eq!(
        (files[0].file.as_str(), files[0].languages.clone()),
        ("snippets/go.json", vec!["go".to_string(), "gomod".into()])
    );
    let e = read_pack(&vsix(&[("extension/readme.md", "")])).unwrap_err();
    assert_eq!(e.message, "The extension has no package.json, so what's in it can't be told.");
    let e = read_pack(b"not a zip at all, not at all").unwrap_err();
    assert_eq!(
        (e.status, e.message.as_str()),
        (Some(502), "The download from Open VSX isn't a whole extension file (no zip directory in it).")
    );
}

#[test]
fn reads_a_folders_own_and_keeps_what_is_off() {
    let _data = crate::store::testing::folder();
    let dir = tempfile::tempdir().unwrap();
    let vs = dir.path().join(".vscode");
    std::fs::create_dir_all(&vs).unwrap();
    std::fs::write(vs.join("b.code-snippets"), "{ \"x\": { \"prefix\": \"x\", \"body\": \"y\" }, }").unwrap();
    std::fs::write(vs.join("a.code-snippets"), "{ nope").unwrap();
    std::fs::write(vs.join("c.json"), "{}").unwrap();
    let got = super::own::read_folder(Some(&dir.path().to_string_lossy())).unwrap();
    assert_eq!(got["files"][0]["file"], ".vscode/a.code-snippets");
    assert!(got["files"][0]["error"].as_str().unwrap().starts_with("It can't be read: "));
    assert_eq!(
        got["files"][1],
        json!({ "file": ".vscode/b.code-snippets", "snippets": { "x": { "prefix": "x", "body": "y" } } })
    );
    assert_eq!(got["files"].as_array().unwrap().len(), 2);
    assert_eq!(super::own::read_folder(Some("rel")).unwrap_err().message, "Say which folder: its full path.");
    assert_eq!(super::own::read_own().unwrap(), Map::new());
    let e = super::state::set_off(&json!({ "sets": ["a"] })).unwrap_err();
    assert_eq!(e.message, "Say which sets and which snippets are off: two lists of names.");
    let out = super::state::set_off(&json!({ "sets": ["js", "js"], "ones": ["js:function"] })).unwrap();
    assert_eq!(out, json!({ "off": { "sets": ["js"], "ones": ["js:function"] }, "packs": [], "snippets": {} }));
    assert_eq!(super::packs::remove(Some("a.b")).unwrap_err().status, Some(404));
}
