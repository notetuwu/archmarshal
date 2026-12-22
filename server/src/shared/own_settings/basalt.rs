// The settings of Basalt a chat may read and change (Settings → Local models → Basalt).
use super::types::*;

pub(super) fn basalt() -> Vec<SettingDef> {
    vec![
        SettingDef {
            id: "basalt.autostart",
            title: "Start Basalt's last model by itself",
            place: "Local models",
            index: "Load at startup",
            at: SettingWhere::Server,
            path: Some("ai.autoStart.basalt"),
            kind: SettingKind::Bool,
            risk: Risk::Archmarshal,
            about: "On: when Archmarshal starts and no local model is loaded, Basalt is started with the pack it ran last. Takes the place of Strata's.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "basalt.context",
            title: "Basalt's context size",
            place: "Local models → Basalt",
            index: "Basalt",
            at: SettingWhere::Server,
            path: Some("ai.basaltCtx"),
            kind: SettingKind::Number,
            choices: numbers(&[
                (32768.0, "32k"),
                (65536.0, "64k"),
                (131072.0, "128k"),
                (262144.0, "256k"),
                (524288.0, "512k"),
                (1048576.0, "1M"),
            ]),
            min: Some(4096.0),
            max: Some(1048576.0),
            unit: Some("tokens"),
            risk: Risk::Archmarshal,
            about: "How much Basalt's model can read and write at once. Used when Basalt is next started.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "basalt.ramCap",
            title: "Basalt's RAM cap",
            place: "Local models → Basalt",
            index: "Basalt",
            at: SettingWhere::Server,
            path: Some("ai.basaltRam"),
            kind: SettingKind::Number,
            min: Some(0.0),
            max: Some(1024.0),
            unit: Some("GiB"),
            risk: Risk::Archmarshal,
            about: "The most RAM Basalt's model weights may take, in GiB (0: Basalt picks). Used when Basalt is next started.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "basalt.keepLoaded",
            title: "Keep Basalt's model loaded",
            place: "Local models → Basalt",
            index: "Basalt",
            at: SettingWhere::Server,
            path: Some("ai.basaltIdle"),
            kind: SettingKind::Choice,
            choices: numbers(&[(15.0, "15 min"), (60.0, "1 h"), (240.0, "4 h"), (0.0, "Always")]),
            risk: Risk::Archmarshal,
            about: "Basalt's model is stopped once nobody asked it anything for this long (Always: until it's stopped by hand).".into(),
            ..Default::default()
        },
        SettingDef {
            id: "basalt.images",
            title: "Basalt reads pictures",
            place: "Local models → Basalt",
            index: "Basalt",
            at: SettingWhere::Server,
            path: Some("ai.basaltVision"),
            kind: SettingKind::Bool,
            risk: Risk::Archmarshal,
            about: "On: Basalt's model is started able to see pictures, for some more RAM. Used when Basalt is next started.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "basalt.thinking",
            title: "Basalt's thinking",
            place: "Local models → Basalt",
            index: "Basalt",
            at: SettingWhere::Server,
            path: Some("ai.basaltEffort"),
            kind: SettingKind::Choice,
            choices: words(&[("low", "Low"), ("high", "High"), ("xhigh", "Max")]),
            risk: Risk::Archmarshal,
            about: "How much Basalt's model thinks before each answer, in chats and apps. Counts from the next message.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "basalt.codeThinking",
            title: "Basalt's thinking in code mode",
            place: "Local models → Basalt",
            index: "Basalt",
            at: SettingWhere::Server,
            path: Some("ai.basaltCodeEffort"),
            kind: SettingKind::Choice,
            choices: words(&[("low", "Low"), ("high", "High"), ("xhigh", "Max")]),
            risk: Risk::Archmarshal,
            about: "The same for code mode. Counts from the next message.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "basalt.thinkingLimit",
            title: "Basalt's thinking limit",
            place: "Local models → Basalt",
            index: "Basalt",
            at: SettingWhere::Server,
            path: Some("ai.basaltThinkLimit"),
            kind: SettingKind::Number,
            min: Some(0.0),
            max: Some(1_000_000.0),
            unit: Some("tokens"),
            risk: Risk::Archmarshal,
            about: "The most one answer's thinking may take before the model has to answer (0: no limit). Used when Basalt is next started.".into(),
            ..Default::default()
        },
    ]
}
