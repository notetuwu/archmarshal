// The settings of chats a chat may read and change (the model a new chat starts with, helpers and the like).
use super::types::*;

pub(super) fn chat() -> Vec<SettingDef> {
    vec![
        SettingDef {
            id: "chat.defaultModel",
            title: "Model a new chat starts with",
            place: "Chat",
            index: "Model a new chat starts with",
            at: SettingWhere::Server,
            path: Some("ai.defaultModel"),
            kind: SettingKind::Model,
            risk: Risk::Archmarshal,
            about: "The model a new chat starts with (none: the first that can use tools).".into(),
            ..Default::default()
        },
        SettingDef {
            id: "chat.helpers",
            title: "Helpers at once for a model on this computer",
            place: "Chat",
            index: "Model a new chat starts with",
            at: SettingWhere::Server,
            path: Some("ai.localHelpers"),
            kind: SettingKind::Choice,
            choices: numbers(&[
                (1.0, "1: one after another"),
                (2.0, "2 at the same time"),
                (3.0, "3 at the same time"),
                (4.0, "4 at the same time"),
                (6.0, "6 at the same time"),
                (8.0, "8 at the same time"),
            ]),
            risk: Risk::Archmarshal,
            about: "How many helpers a local model may have at work at once in code mode (more needs the memory, and a server set to answer several).".into(),
            ..Default::default()
        },
        SettingDef {
            id: "chat.ollamaContext",
            title: "Context for Ollama models",
            place: "Chat",
            index: "Context for Ollama models",
            at: SettingWhere::Server,
            path: Some("ai.numCtx"),
            kind: SettingKind::Choice,
            choices: numbers(&[
                (4096.0, "4,096"),
                (8192.0, "8,192"),
                (16384.0, "16,384"),
                (32768.0, "32,768"),
                (65536.0, "65,536"),
                (131072.0, "131,072"),
            ]),
            unit: Some("tokens"),
            risk: Risk::Archmarshal,
            about: "The context asked of Ollama for every chat with one of its models, in tokens.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "chat.suggestNext",
            title: "Suggest what I might write next",
            place: "Chat",
            index: "Suggest what I might write next",
            at: SettingWhere::Browser,
            kind: SettingKind::Bool,
            risk: Risk::Archmarshal,
            about: "After an answer, the empty message box shows what the person would likely write next (Tab takes it): one short extra request per answer.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "chat.instructions",
            title: "Anything it should always know or do",
            place: "Chat",
            index: "Anything it should always know or do",
            at: SettingWhere::Server,
            path: Some("ai.instructions"),
            kind: SettingKind::Text,
            most: Some(4000),
            risk: Risk::Archmarshal,
            about: "What every chat is told about the person and how to answer (the person's standing instructions). Changing it replaces the whole text.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "chat.alerts",
            title: "Tell me when a chat needs me",
            place: "Chat",
            index: "Tell me when a chat needs me",
            at: SettingWhere::Browser,
            kind: SettingKind::Choice,
            choices: words(&[
                ("off", "Not at all"),
                ("app", "In the window"),
                ("desktop", "In the window and on the desktop"),
            ]),
            risk: Risk::Archmarshal,
            about: "How the person is told that a chat finished, asks something or wants an OK. Turning it off is theirs to choose; the asking in the chat itself stays.".into(),
            ..Default::default()
        },
    ]
}
