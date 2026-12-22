// The setting of Claude Code a chat may read and change (Settings → Online models → Claude Code).
use super::types::*;

pub(super) fn claude() -> Vec<SettingDef> {
    vec![SettingDef {
        id: "claude.context",
        title: "Claude's context size",
        place: "Online models → Claude Code",
        index: "Claude's context size",
        at: SettingWhere::Server,
        path: Some("ai.claudeWindow"),
        kind: SettingKind::Choice,
        choices: numbers(&[(0.0, "Automatic"), (200000.0, "200k"), (400000.0, "400k"), (1000000.0, "1M")]),
        risk: Risk::Archmarshal,
        about: "How full a code chat with Claude gets before Claude Code sums it up (Automatic: as Claude Code has it for the model). More remembers more and uses more of the plan. Counts from the next message.".into(),
        ..Default::default()
    }]
}
