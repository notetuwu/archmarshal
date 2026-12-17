// Mail's desk: what the Mail page shows and what's in its compose window, as the page tells the server, and what the
// chat's mail tools (server/apps/mail/) ask the page to do: show a search, open a conversation, go back to the list,
// open the compose window, change its fields, send what it shows (only after the person said yes). The server keeps
// it in server/mail_desk; the page hears the commands in src/mailDesk.ts and does them in MailView and MailCompose.
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

/// What an app's page is showing, in the portal's words (the protocol's PortalView). For Mail: senders and
/// subjects, never what an email says.
pub use crate::shared::protocol::PortalView;

/// A conversation in the list the page shows.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct DeskItem {
    pub account: String,
    pub id: String,
    pub from: String,
    pub subject: String,
    pub date: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub unread: Option<bool>,
}
str_enum! {
    pub enum ComposeKind { New = "new", Reply = "reply", Forward = "forward", Draft = "draft" }
}
/// The email being written, as its window shows it now: `body` is its text in plain words, without the signature.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct DeskCompose {
    pub kind: ComposeKind,
    pub account: String,
    pub to: String,
    pub cc: String,
    pub bcc: String,
    pub subject: String,
    pub body: String,
    pub files: Vec<String>,
}
str_enum! {
    pub enum ComposeField { To = "to", Cc = "cc", Bcc = "bcc", Subject = "subject", Body = "body" }
}
pub const COMPOSE_FIELDS: &[ComposeField] = ComposeField::ALL;

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct DeskOpen {
    pub account: String,
    pub id: String,
    pub subject: String,
}
/// What the page last said it shows.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct DeskState {
    /// The search in Mail's search field ("" for none), and the place shown without one ("Inbox").
    pub query: String,
    pub place: String,
    pub items: Vec<DeskItem>,
    /// The conversation open in the reading view.
    pub open: Option<DeskOpen>,
    pub compose: Option<DeskCompose>,
    pub view: PortalView,
    pub at: i64,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Replace {
    pub find: String,
    pub with: String,
}
/// A change to the email being written. Each field that's set is replaced, but only if it still holds `base`'s
/// value (what the tool read): what the person typed since is never written over. `add` goes under the text as a
/// paragraph of its own; `replace` changes one passage of it.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Fill {
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub to: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub cc: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub bcc: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub subject: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub body: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub add: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub replace: Option<Replace>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Thread {
    pub account: String,
    pub thread: String,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "do", rename_all = "lowercase")]
pub enum DeskOrder {
    Search {
        q: String,
    },
    Open {
        account: String,
        thread: String,
    },
    List,
    /// The compose window opened with these fields (src/MailCompose.tsx Draft).
    Compose {
        draft: Map<String, Value>,
        #[serde(skip_serializing_if = "Option::is_none", default)]
        open: Option<Thread>,
    },
    Fill {
        set: Fill,
        base: IndexMap<ComposeField, String>,
    },
    /// The page says what it shows now (and what's in the compose window).
    Report,
    /// Send what the compose window shows, if it still is `expect`.
    Send {
        expect: DeskCompose,
    },
    /// The list is read again (conversations were archived or moved).
    Reload,
    /// The chat `chat` asks the person (its card's Allow or Deny) whether to send it; "" when that's over.
    Asking {
        text: String,
        chat: String,
    },
}
/// A command as the page gets it: `front` brings Mail to the front first (a turn that is the person's own).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct DeskCommand {
    #[serde(flatten)]
    pub order: DeskOrder,
    pub id: i64,
    pub front: bool,
}
/// What the page answers to a command.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct DeskAck {
    pub id: i64,
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub error: Option<String>,
    /// None: not said; Some(None): null.
    #[serde(skip_serializing_if = "Option::is_none", default, with = "crate::shared::macros::nullable")]
    pub compose: Option<Option<DeskCompose>>,
    /// For "fill": the fields changed, and those left as the person typed them.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub changed: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub kept: Option<Vec<String>>,
}
