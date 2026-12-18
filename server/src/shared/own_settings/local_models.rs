// The settings of local models (Ollama, Strata, other local servers) a chat may read and change.
use super::types::*;

pub(super) fn local_models() -> Vec<SettingDef> {
    vec![
        SettingDef {
            id: "ollama.autostart",
            title: "Start Ollama by itself when it isn't running",
            place: "Local models → Ollama",
            index: "Ollama",
            at: SettingWhere::Server,
            path: Some("ai.autoStart.ollama"),
            kind: SettingKind::Bool,
            risk: Risk::Archmarshal,
            about: "On: Ollama is started with Archmarshal (and when its settings are opened) whenever it's installed and not running.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "strata.autostart",
            title: "Start Strata's last model by itself",
            place: "Local models → Strata",
            index: "Strata",
            at: SettingWhere::Server,
            path: Some("ai.autoStart.strata"),
            kind: SettingKind::Bool,
            risk: Risk::Archmarshal,
            about: "On: when Archmarshal starts and Strata serves nothing, the model it ran last is started (it then fills the graphics card until stopped).".into(),
            ..Default::default()
        },
        SettingDef {
            id: "strata.context",
            title: "Strata's context size",
            place: "Local models → Strata",
            index: "Strata's context size",
            at: SettingWhere::Server,
            path: Some("ai.strataCtx"),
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
            max: Some(8388608.0),
            unit: Some("tokens"),
            risk: Risk::Archmarshal,
            about: "How much Strata's model can read and write at once. Used when a model is next started (strata_restart applies it now). Bigger takes more memory.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "strata.thinking",
            title: "Strata's thinking",
            place: "Local models → Strata",
            index: "Strata",
            at: SettingWhere::Server,
            path: Some("ai.strataEffort"),
            kind: SettingKind::Choice,
            choices: words(&[
                ("off", "Off"),
                ("low", "Low"),
                ("high", "High"),
                ("xhigh", "Max"),
            ]),
            risk: Risk::Archmarshal,
            about: "How much Strata's model thinks before each answer, in chats and apps. Counts from the next message.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "strata.codeThinking",
            title: "Strata's thinking in code chats",
            place: "Local models → Strata",
            index: "Strata",
            at: SettingWhere::Server,
            path: Some("ai.codeEffort"),
            kind: SettingKind::Choice,
            choices: words(&[
                ("low", "Low"),
                ("high", "High"),
                ("xhigh", "Max"),
            ]),
            risk: Risk::Archmarshal,
            about: "How much Strata's model thinks before each step in code mode. Counts from the next message.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "strata.keepLoaded",
            title: "Keep Strata's model loaded",
            place: "Local models → Strata",
            index: "Keep Strata's model loaded",
            at: SettingWhere::Server,
            path: Some("ai.strataIdle"),
            kind: SettingKind::Choice,
            choices: numbers(&[
                (15.0, "15 min"),
                (60.0, "1 h"),
                (240.0, "4 h"),
                (0.0, "Always"),
            ]),
            risk: Risk::Archmarshal,
            about: "Strata's model is stopped once nobody asked it anything for this long (Always: until it's stopped by hand).".into(),
            ..Default::default()
        },
        SettingDef {
            id: "strata.downloadSpeed",
            title: "Strata's download speed",
            place: "Local models → Strata",
            index: "Strata's download speed",
            at: SettingWhere::Server,
            path: Some("ai.strataRate"),
            kind: SettingKind::Choice,
            choices: numbers(&[
                (0.0, "No limit"),
                (5.0, "5 MB/s"),
                (10.0, "10 MB/s"),
                (25.0, "25 MB/s"),
                (50.0, "50 MB/s"),
                (100.0, "100 MB/s"),
            ]),
            risk: Risk::Archmarshal,
            about: "How fast Strata may download a model, so the rest of the network stays usable. Applies at once, also to a download under way.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "local.find",
            title: "Look for other local servers on their usual ports",
            place: "Local models → Other local servers",
            index: "Other local servers",
            at: SettingWhere::Server,
            path: Some("ai.findLocal"),
            kind: SettingKind::Bool,
            risk: Risk::Archmarshal,
            about: "Also find LM Studio, llama.cpp, Jan and others on their usual ports, for the model menu.".into(),
            ..Default::default()
        },
    ]
}
