// Terminals: real shells on this computer (portable-pty — ConPTY on Windows), kept running here while the page is on
// another view or being reloaded, with their output streamed over a WebSocket (`/api/term/ws?id=…`; the page's part
// is src/term/). The last half-megabyte of a session is kept to replay to a page that attaches late, so a terminal
// "keeps what was in it". Saved terminals (data/terminals.json) open from the sidebar with a click — an SSH session
// included; a password kept for one (data/term-secrets.json, encrypted with Windows' own DPAPI and never sent to the
// page) is typed into the session with Enter at the question. Only this computer's own pages reach any of it (the
// server checks before the API and before the WebSocket is upgraded).
mod chat_tools;
#[cfg(windows)]
mod dpapi;
mod end;
mod plan;
mod pump;
mod routes;
mod saved;
mod secrets;
mod sessions;
mod shells;
mod shells_found;
mod socket;
#[cfg(test)]
mod tests;

pub use chat_tools::{
    term_keep, term_kept, term_open, term_output, term_sessions, term_shells, term_tap, term_type, term_use,
};
pub use end::end_all_shells;
pub use routes::handle_term;
pub use shells::{TermShell, apart, shells};
pub use socket::term_upgrade;
