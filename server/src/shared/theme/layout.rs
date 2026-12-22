// How the window is laid out and how things move in it (Settings → Theme → Layout): the person's, kept when the colours
// change. The page's twin is shared/theme/layout.ts.
use serde::{Deserialize, Serialize};
use serde_json::Value;

str_enum! {
    pub enum SideBar { Fixed = "fixed", Project = "project" }
}
str_enum! {
    pub enum ProjectOpens { Chat = "chat", Both = "both", Code = "code", Last = "last" }
}
str_enum! {
    pub enum ChatSide { Right = "right", Left = "left" }
}
str_enum! {
    pub enum SideTabs { Named = "named", All = "all" }
}
str_enum! {
    pub enum Look { Quiet = "quiet", Colour = "colour" }
}
str_enum! {
    pub enum WordsCome { Fade = "fade", Rise = "rise", Plain = "plain" }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Layout {
    /// The left bar: always the same one, or the project's own while the person is in it.
    pub side: SideBar,
    /// With the project's own bar: what a project shows when it's opened.
    pub opens: ProjectOpens,
    /// The side the chat is on beside the code.
    pub chat_side: ChatSide,
    pub tabs: SideTabs,
    /// Whether the open chats are tabs above the chat too.
    pub chat_tabs: bool,
    /// Whether what's chosen is grey and buttons have no frames, or they wear the accent.
    pub look: Look,
    /// How strongly the background picture is frosted, in percent.
    pub frost: u8,
    /// How an answer's words come in, in the chat and in the bubble on the desktop.
    pub words: WordsCome,
    /// Whether the text cursor glides to its next place.
    pub caret: bool,
    /// The installed app on Windows: a window of its own with a top bar (desktop/own), not a browser's app window.
    pub top_bar: bool,
}
impl Default for Layout {
    fn default() -> Layout {
        Layout {
            side: SideBar::Fixed,
            opens: ProjectOpens::Chat,
            chat_side: ChatSide::Right,
            tabs: SideTabs::All,
            chat_tabs: false,
            look: Look::Quiet,
            frost: 40,
            words: WordsCome::Fade,
            caret: true,
            top_bar: true,
        }
    }
}

/// A layout with anything missing or odd replaced by the default's.
pub fn clean_layout(l: Option<&Value>) -> Layout {
    let d = Layout::default();
    let get = |k: &str| l.and_then(|l| l.get(k));
    let word = |k: &str| get(k).and_then(Value::as_str);
    let flag = |k: &str, or: bool| get(k).and_then(Value::as_bool).unwrap_or(or);
    Layout {
        side: word("side").and_then(SideBar::parse).unwrap_or(d.side),
        opens: word("opens").and_then(ProjectOpens::parse).unwrap_or(d.opens),
        chat_side: word("chatSide").and_then(ChatSide::parse).unwrap_or(d.chat_side),
        tabs: word("tabs").and_then(SideTabs::parse).unwrap_or(d.tabs),
        chat_tabs: flag("chatTabs", d.chat_tabs),
        look: word("look").and_then(Look::parse).unwrap_or(d.look),
        // (It was only on or off once.)
        frost: match get("frost") {
            Some(Value::Bool(false)) => 0,
            Some(v) => v.as_f64().map_or(d.frost, |n| n.clamp(0.0, 100.0).round() as u8),
            None => d.frost,
        },
        words: word("words").and_then(WordsCome::parse).unwrap_or(d.words),
        caret: flag("caret", d.caret),
        top_bar: flag("topBar", d.top_bar),
    }
}

#[test]
fn a_layout_is_made_whole() {
    let l = clean_layout(Some(&serde_json::json!({ "side": "project", "opens": "x", "caret": false, "frost": "no" })));
    assert_eq!(l, Layout { side: SideBar::Project, caret: false, ..Layout::default() });
    assert_eq!(clean_layout(None), Layout::default());
    let frost = |v: serde_json::Value| clean_layout(Some(&serde_json::json!({ "frost": v }))).frost;
    assert_eq!([frost(false.into()), frost(true.into()), frost(70.into()), frost(900.into())], [0, 40, 70, 100]);
}
