use super::find::absolute;
use super::keys::{clean_keys, read_keys, write_keys};
use super::pipe::{frame, frames, initialize};
use super::servers::server;
use crate::base::*;
use std::path::Path;

#[test]
fn takes_frames_off_and_puts_them_on() {
    let mut buf =
        b"Content-Length: 2\r\n\r\n{}junk\r\n\r\nContent-Length: 5\r\n\r\n[1,2]Content-Length: 9\r\n\r\n{\"a".to_vec();
    assert_eq!(frames(&mut buf), vec!["{}".to_string(), "[1,2]".to_string()]);
    assert_eq!(buf, b"Content-Length: 9\r\n\r\n{\"a".to_vec());
    assert_eq!(&frame("é")[..], "Content-Length: 2\r\n\r\né".as_bytes());
}

#[test]
fn completes_the_first_message() {
    let root = Path::new(if cfg!(windows) { r"C:\work\shop" } else { "/work/shop" });
    let html = server("html").unwrap();
    let m = r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"rootUri":"file:///w","initializationOptions":{"provideFormatter":false}}}"#;
    let out: Value = serde_json::from_str(&initialize(m, html.old.as_ref().unwrap().init, root).unwrap()).unwrap();
    let p = &out["params"];
    assert_eq!(p["workspaceFolders"], json!([{ "uri": "file:///w", "name": "shop" }]));
    assert_eq!(
        p["initializationOptions"],
        json!({ "provideFormatter": false, "embeddedLanguages": { "css": true, "javascript": true } })
    );
    assert_eq!(p["processId"], json!(std::process::id()));
    let keys: Vec<&String> = p.as_object().unwrap().keys().collect();
    assert_eq!(keys, ["rootUri", "initializationOptions", "processId", "workspaceFolders"]);
    // Others pass as they are; without a rootUri the folder has no uri.
    assert_eq!(initialize(r#"{"method":"initialized"}"#, None, root), None);
    let rust = server("rust").unwrap();
    let out = initialize(r#"{"method":"initialize"}"#, rust.init, root).unwrap();
    assert!(out.contains(r#""workspaceFolders":[{"name":"shop"}]"#) && !out.contains("initializationOptions"));
}

#[test]
fn keeps_only_good_shortcuts() {
    let _data = crate::store::testing::folder();
    assert_eq!(read_keys().len(), 0);
    let raw = json!({ "a.b": ["Ctrl+A", "", 3, "x".repeat(61), "B", "C", "D", "E"], "bad id": ["X"], "c": "no" });
    let k = clean_keys(&raw);
    assert_eq!(js::json(&k), r#"{"a.b":["Ctrl+A","B","C","D"]}"#);
    write_keys(&k).unwrap();
    assert_eq!(read_keys(), k);
    assert_eq!(clean_keys(&json!([["K"]])).get("0"), Some(&vec!["K".to_string()]));
}

#[test]
fn knows_absolute_paths_as_node_does() {
    assert!(absolute("/x"));
    assert!(!absolute("x/y"));
    if cfg!(windows) {
        assert!(absolute(r"C:\x") && absolute(r"\x") && !absolute("C:x"));
    }
}

#[test]
fn says_how_to_install_rust_analyzer() {
    let said = "error: Unknown binary 'rust-analyzer.exe' in official toolchain 'stable-x86_64-pc-windows-msvc'.";
    assert!(super::find::not_in_rustup(said).unwrap().contains("rustup component add rust-analyzer"));
    assert!(super::find::not_in_rustup("thread 'main' panicked").is_none());
}

#[test]
fn lists_the_servers() {
    let _data = crate::store::testing::folder();
    let l = super::install::list_json(None);
    let s = &l["servers"];
    assert_eq!(l.as_object().unwrap().keys().next().unwrap(), "npm");
    assert_eq!(l["npm"], true);
    assert_eq!(
        s[0],
        json!({ "id": "typescript", "name": "TypeScript and JavaScript", "exts": ["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs"], "source": "download", "ready": false, "what": "typescript", "size": 11 })
    );
    assert_eq!((&s[1]["what"], &s[2]["what"], &s[4]["size"]), (&json!("pyrefly"), &json!("biome"), &json!(37)));
    assert_eq!(s[5]["source"], "path");
    // One npm installed before is said, and used while Node is there.
    let web = super::find::kit_dir("web").join("node_modules/vscode-langservers-extracted");
    std::fs::create_dir_all(web.join("bin")).unwrap();
    std::fs::write(web.join("bin/vscode-css-language-server"), "").unwrap();
    std::fs::write(web.join("package.json"), r#"{"version":"4.10.0"}"#).unwrap();
    let css = &super::install::list_json(None)["servers"][2];
    assert_eq!(css["old"], "vscode-langservers-extracted 4.10.0");
    assert_eq!(css["ready"], super::find::node().is_some());
    task::run(async {
        assert!(super::install::remove("rust").await.unwrap_err().message.contains("a program of your own"));
        assert!(super::install::remove("css").await.is_ok());
    });
    assert!(!super::find::kit_dir("web").exists());
    assert!(super::install::list_json(None)["servers"][2].get("old").is_none());
}
