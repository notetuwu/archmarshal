// The portal's HTTP server: who may ask what (the API, the MCP server of code chats, the built page), and the
// WebSockets for terminals, language servers and the page's own streams.
use super::respond::{error, refused};
use super::{api::api, static_files::serve_built};
use crate::base::reply::{self, Reply};
use crate::base::serve::Handler;
use crate::base::{Fail, Handled, Rc, Req};
use crate::remote::{handle_remote, is_local_host};

/// What the server does with a request, its WebSockets included (`prod`: it serves the built page too).
pub fn handler(prod: bool) -> Handler {
    Rc::new(move |req: Rc<Req>| {
        Box::pin(async move {
            if upgrade(&req) {
                return socket(&req);
            }
            answer(&req, prod).await
        })
    })
}

/// The request asks to become something else than HTTP (Node's "upgrade" event).
fn upgrade(req: &Req) -> bool {
    !req.header("upgrade").is_empty()
        && req.header("connection").split(',').any(|t| t.trim().eq_ignore_ascii_case("upgrade"))
}
/// What Node's socket.destroy() did: nothing more on this connection.
fn destroyed() -> Reply {
    reply::whole(400, &[("connection", "close")], "")
}

// A terminal's output streams over a WebSocket (term), and so does what a language server says (code::editor):
// this computer only, as the API is.
fn socket(req: &Rc<Req>) -> Reply {
    let p = req.path();
    // The page's long-lived streams, all on one socket (events_socket): whoever may use the API, a paired phone too,
    // since each stream is asked again with this request's own headers and checked as any request is.
    if p == "/api/events/ws" {
        return if refused(req) {
            destroyed()
        } else {
            crate::events_socket::events_upgrade(req, crate::share::api_port())
        };
    }
    // (Never from a phone: a terminal is this computer's whole shell.)
    if !is_local_host(req) {
        destroyed()
    } else if p.starts_with("/api/term/ws") && !refused(req) {
        crate::term::term_upgrade(req)
    } else if p == "/api/code/lsp/ws" && !refused(req) {
        crate::code::editor::lsp_upgrade(req)
    } else {
        destroyed()
    }
}

/// A route's answer; None is "Not found", an error is `{ error }` with its status (500 when it has none).
fn settle(h: Handled, none: &str) -> Reply {
    match h {
        Ok(Some(r)) => r,
        Ok(None) => failed(404, none),
        Err(e) => failed(e.status.unwrap_or(500), &e.message),
    }
}
fn failed(status: u16, message: &str) -> Reply {
    error(status, message).ok().flatten().unwrap_or_else(|| reply::whole(status, &[], ""))
}

async fn answer(req: &Rc<Req>, prod: bool) -> Reply {
    let p = req.path().to_string();
    if p.starts_with("/api/") {
        let local = is_local_host(req);
        // (Pairing a phone is answered before it's paired: remote says what of it may come from where.)
        if p.starts_with("/api/remote") && !(local && refused(req)) {
            match handle_remote(req, local && !refused(req)).await {
                Ok(Some(r)) => return r,
                Ok(None) => {}
                Err(e) => return failed(400, &e.message),
            }
        }
        if refused(req) {
            return failed(403, "This only answers on this computer.");
        }
        // (Drive's files: its uploads are streamed, so it comes before anything reads the body.)
        if p.starts_with("/api/drive/") {
            return settle(crate::drive::handle_drive(req, local).await, "Not found");
        }
        // Sharing Drive folders with other people (share): the owner's own routes, behind the same check as the rest
        // of the API (this computer's page, or a paired phone).
        if p == "/api/drive-shares" || p.starts_with("/api/drive-shares/") {
            return settle(crate::share::handle_drive_shares(req, local).await, "Not found");
        }
        return settle(api(req).await, "Not found");
    }
    // The MCP server a project's code chat talks to the other chats through (code::mcp): only the harness on this
    // computer, with its run's token.
    if p.starts_with("/mcp/") {
        if refused(req) || !is_local_host(req) || !req.header("origin").is_empty() {
            return failed(403, "Not for you.");
        }
        return settle(crate::code::mcp::handle_mcp(req).await, "No such token.");
    }
    // While developing, Vite serves the page (and passes /api on to this server); once built, it's served from here.
    if prod {
        return serve_built(&p).await.unwrap_or_else(|_: Fail| failed(400, "That request can't be read."));
    }
    reply::whole(
        404,
        &[("content-type", "text/plain")],
        "This is the API. The page is served by Vite while developing (npm run dev).",
    )
}
