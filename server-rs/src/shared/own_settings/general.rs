// The general settings a chat may read and change: language, start page and updates.
use super::types::*;
use crate::shared::languages::languages;

pub(super) fn general() -> Vec<SettingDef> {
    vec![
        SettingDef {
            id: "app.language",
            title: "Language",
            place: "Language",
            index: "Language",
            at: SettingWhere::Browser,
            kind: SettingKind::Choice,
            choices: Some(languages().map(|l| (Choice::Str(l.code), l.name.to_string())).collect()),
            risk: Risk::Archmarshal,
            about: "The language Archmarshal's page shows its words, dates and numbers in, in this browser. It doesn't change what a chat answers in (that follows what the user writes).".into(),
            ..Default::default()
        },
        SettingDef {
            id: "start",
            title: "When it opens, show",
            place: "Start page",
            index: "When it opens, show",
            at: SettingWhere::Server,
            path: Some("start"),
            kind: SettingKind::Text,
            most: Some(200),
            risk: Risk::Archmarshal,
            about: "What shows when Archmarshal is opened on its bare address: \"new\" (a new chat), \"last\" (where this browser left off), \"project <name or id>\" or \"app <id>\".".into(),
            ..Default::default()
        },
    ]
}

pub(super) fn updates() -> Vec<SettingDef> {
    vec![
        SettingDef {
            id: "updates",
            title: "Updates",
            place: "Updates",
            index: "Updates",
            at: SettingWhere::Route,
            kind: SettingKind::Info,
            risk: Risk::Archmarshal,
            read_only: Some(true),
            about: "The version that runs and whether there is a newer one (looked for on GitHub when read). Installing one is the person's: Settings → Updates.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "updates.auto",
            title: "Check automatically",
            place: "Updates",
            index: "Updates",
            at: SettingWhere::Route,
            kind: SettingKind::Bool,
            risk: Risk::Archmarshal,
            about: "The installed app looks for a newer version by itself every hour (a copy run from its folder doesn't update itself).".into(),
            ..Default::default()
        },
    ]
}
