// Tests of Basalt's parts that need no engine: the packs found, the command line, /health, the errors in plain words.
use super::config::{Pack, packs_at, same_pack};
use super::health::health_of_value;
use super::launch::args;
use super::words::{plain_error, why_stopped};
use crate::base::json;

#[test]
fn packs_of_a_folder_or_a_file() {
    let dir = std::env::temp_dir().join(format!("basalt-test-{}", std::process::id()));
    std::fs::create_dir_all(dir.join("nano")).unwrap();
    std::fs::write(dir.join("nano").join("Nano-MXFP4.basalt"), b"x").unwrap();
    std::fs::write(dir.join("Big.basalt"), b"xx").unwrap();
    std::fs::write(dir.join("notes.txt"), b"x").unwrap();
    let names = |p: &std::path::Path| packs_at(p).into_iter().map(|p| p.name).collect::<Vec<_>>();
    assert_eq!(names(&dir), ["Big", "Nano-MXFP4"]);
    assert_eq!(names(&dir.join("Big.basalt")), ["Big"]);
    assert!(names(&dir.join("notes.txt")).is_empty() && names(&dir.join("gone")).is_empty());
    let _ = std::fs::remove_dir_all(&dir);
    assert!(same_pack("Mistral-5-Nano-Preview-MXFP4", "Mistral-5-Nano-Preview MXFP4"));
    assert!(!same_pack("Nano-MXFP4", "Big"));
}
#[test]
fn the_command_line() {
    let pack = Pack { name: "Nano".into(), path: "Nano.basalt".into(), size: 1 };
    let mut ai = crate::store::defaults().ai;
    let said = args(&pack, 8000, &ai).join(" ");
    assert_eq!(
        said,
        "serve Nano.basalt --max-context 131072 --vision dynamic --host 127.0.0.1 --port 8000 --alias Nano --resident-budget-gib 24 --ram-reserve-mib 4096"
    );
    (ai.basalt_ram, ai.basalt_vision, ai.basalt_think_limit) = (0, false, 8192);
    let said = args(&pack, 8000, &ai).join(" ");
    assert!(!said.contains("--resident-budget-gib"));
    assert!(said.contains("--vision off") && said.contains("--reasoning-budget-tokens 8192"));
}
#[test]
fn only_basalt_is_taken_for_basalt() {
    assert!(health_of_value(&json!({ "status": "ok", "model": "x" })).is_none());
    let h =
        health_of_value(&json!({ "service": "basalt", "model": "m", "loaded": false, "max_context": 4096 })).unwrap();
    assert!(!h.loaded && h.model == "m" && h.context == 4096);
}
#[test]
fn errors_in_plain_words() {
    assert!(plain_error("request exceeds the context window: prompt (9 tokens)").contains("doesn't fit"));
    assert!(plain_error("RAM critical (760 MiB free < 1024 MiB hard floor): request stopped").contains("memory"));
    assert_eq!(plain_error("something else"), "something else");
    let log = "[server] loading\nbasalt: error: the KV does not fit\n[server] bye";
    assert_eq!(why_stopped(log, "78"), "basalt: error: the KV does not fit");
    assert!(why_stopped("", "1").contains("exit code 1"));
}
