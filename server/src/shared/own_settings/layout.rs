// Archmarshal's own settings, part of the table (settings.rs): how the window is laid out and how things move in it.
use super::types::*;

pub(super) fn layout() -> Vec<SettingDef> {
    vec![
        SettingDef {
            id: "theme.layout.side",
            title: "Side bar in a project",
            place: "Theme → Layout",
            index: "Layout",
            at: SettingWhere::Server,
            path: Some("theme.layout.side"),
            kind: SettingKind::Choice,
            choices: words(&[("fixed", "Always the same"), ("project", "The project's own")]),
            risk: Risk::Archmarshal,
            about: "Always the same: the left bar never changes. The project's own: in a project it shows that project's chats, files and tools.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "theme.layout.opens",
            title: "What a project opens with",
            place: "Theme → Layout",
            index: "Layout",
            at: SettingWhere::Server,
            path: Some("theme.layout.opens"),
            kind: SettingKind::Choice,
            choices: words(&[("chat", "Chat"), ("both", "Chat and code"), ("code", "Code"), ("last", "As I left it")]),
            risk: Risk::Archmarshal,
            about: "With the project's own side bar: what a project shows when it's opened.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "theme.layout.chatSide",
            title: "Side the chat is on",
            place: "Theme → Layout",
            index: "Layout",
            at: SettingWhere::Server,
            path: Some("theme.layout.chatSide"),
            kind: SettingKind::Choice,
            choices: words(&[("right", "Right"), ("left", "Left")]),
            risk: Risk::Archmarshal,
            about: "Which side of the code the chat is on, in a project and in a chat in code mode.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "theme.layout.tabs",
            title: "Tabs in the project's side bar",
            place: "Theme → Layout",
            index: "Layout",
            at: SettingWhere::Server,
            path: Some("theme.layout.tabs"),
            kind: SettingKind::Choice,
            choices: words(&[("all", "All, as icons"), ("named", "Main ones, with a name")]),
            risk: Risk::Archmarshal,
            about: "With the project's own side bar: all tabs as icons, or the main ones with the chosen one's name and the rest in a menu.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "theme.layout.chatTabs",
            title: "Open chats as tabs above the chat",
            place: "Theme → Layout",
            index: "Layout",
            at: SettingWhere::Server,
            path: Some("theme.layout.chatTabs"),
            kind: SettingKind::Bool,
            risk: Risk::Archmarshal,
            about: "With the project's own side bar: whether the open chats are tabs above the chat too.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "theme.layout.look",
            title: "Look",
            place: "Theme → Layout",
            index: "Layout",
            at: SettingWhere::Server,
            path: Some("theme.layout.look"),
            kind: SettingKind::Choice,
            choices: words(&[("quiet", "Quiet"), ("colour", "Colourful")]),
            risk: Risk::Archmarshal,
            about: "With the project's own side bar. Quiet: what's chosen is grey and buttons have no frames. Colourful: they use the accent colour.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "theme.layout.frost",
            title: "Frosted background",
            place: "Theme → Layout",
            index: "Layout",
            at: SettingWhere::Server,
            path: Some("theme.layout.frost"),
            kind: SettingKind::Number,
            min: Some(0.0),
            max: Some(100.0),
            unit: Some("%"),
            risk: Risk::Archmarshal,
            about: "With the project's own side bar and a background picture: how strongly the picture is blurred and darkened, like frosted glass. 0 is off.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "theme.layout.words",
            title: "How answers appear",
            place: "Theme → Motion",
            index: "Motion",
            at: SettingWhere::Server,
            path: Some("theme.layout.words"),
            kind: SettingKind::Choice,
            choices: words(&[("fade", "Words fade in"), ("rise", "Words rise"), ("plain", "At once")]),
            risk: Risk::Archmarshal,
            about: "How an answer's words come in while it's written, in the chat and in the bubble on the desktop.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "theme.layout.caret",
            title: "Smooth text cursor",
            place: "Theme → Motion",
            index: "Motion",
            at: SettingWhere::Server,
            path: Some("theme.layout.caret"),
            kind: SettingKind::Bool,
            risk: Risk::Archmarshal,
            about: "Whether the text cursor glides to its next place instead of jumping.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "theme.layout.topBar",
            title: "Own top bar",
            place: "Theme → Layout",
            index: "Layout",
            at: SettingWhere::Server,
            path: Some("theme.layout.topBar"),
            kind: SettingKind::Bool,
            risk: Risk::Archmarshal,
            about: "The installed app on Windows: a window of its own with menus and search in its top bar, instead of a browser's app window. Applies the next time the window opens.".into(),
            ..Default::default()
        },
    ]
}
