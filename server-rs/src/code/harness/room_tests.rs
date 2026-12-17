// How long one answer of a local model in code mode may be: a file is written in one answer, and one cut off at the
// limit isn't written at all. (tests/answer-room.test.ts)
use super::models::{answer_room, answer_room_of, point_at};
use super::prompts::system_for;
use crate::ai::Found;
use crate::base::*;
use crate::code::scope::Scope;
use crate::shared::code::CodeAllow;
use crate::shared::types::Provider;

fn of(id: &str, kind: &str) -> Provider {
    serde_json::from_value(
        json!({ "id": id, "kind": kind, "name": id, "baseUrl": "http://127.0.0.1:9", "local": true, "place": "here" }),
    )
    .unwrap()
}

#[test]
fn answer_room_by_context() {
    let got: Vec<i64> = [4096, 16_384, 32_768, 65_536, 131_072, 524_288].into_iter().map(answer_room).collect();
    assert_eq!(got, [8192, 8192, 8192, 16_384, 32_000, 32_000]);

    let data = crate::store::testing::folder();
    crate::store::write_settings(&json!({ "ai": { "strataCtx": 524_288, "numCtx": 16_384 } })).unwrap();
    let (strata, ollama) = (of("strata", "openai"), of("ollama", "ollama"));
    let room = |p: &Provider| {
        point_at(&Found { provider: p.clone(), model: "m".into() }).0["CLAUDE_CODE_MAX_OUTPUT_TOKENS"].clone()
    };
    assert_eq!(room(&strata), "32000");
    assert_eq!(room(&ollama), "8192");
    assert_eq!(answer_room_of(&of("claude", "claude")), None);

    // Told to write long files in parts only where the room is small.
    let folder = files::text(data.path());
    let scope = Scope { folder: folder.clone(), roots: vec![folder], ..Default::default() };
    let told = |p: &Provider| {
        let s = system_for(&crate::store::new_chat(), CodeAllow::Edits, true, true, &scope, answer_room_of(p));
        s.contains("in parts: the first part with Write")
    };
    assert_eq!([told(&ollama), told(&strata)], [true, false]);
    let s = system_for(&crate::store::new_chat(), CodeAllow::Edits, true, true, &scope, Some(8192));
    assert!(s.contains("room for about 8,000 tokens") && s.contains("more than about 200 lines in parts"));
}
