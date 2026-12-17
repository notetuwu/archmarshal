// A stand-in for Gmail, for tests only: a small mailbox in memory with a few dozen made-up emails (purchases from
// Steam this year and last, newsletters, a conversation, a booking and an invoice with files), answering the same
// requests google/ sends Gmail's API. It's used only when the server is started with MAIL_FAKE=1 (store::fake), as
// tests/mail-fake.ts is by the TypeScript; the normal start never touches it. Nothing leaves this computer: sending
// only adds the email to the box and to the log of what was sent.
// Parts: data.rs (the mailbox), query.rs (Gmail's search), api.rs (the requests).
mod api;
mod data;
mod data_fill;
mod query;
mod raw;
mod view;

pub use api::fake_gmail;
pub use data::{FAKE_ACCOUNT, Sent, labels_of, sent_log};
pub use query::parse_query;
