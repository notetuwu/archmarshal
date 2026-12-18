// An app's page as the portal embeds it: for each added app, a local port of its own that passes everything on to
// the app, with the portal's address and the app's token added to each request (so the app can use what it was
// granted, see app_share) and two small things added to its page: `window.__PORTAL__` (the portal's name, and dark or
// light), which is how the page knows it is inside a portal, and a stylesheet with the portal's colours and font as
// CSS variables (shared/protocol). The app does the rest itself. Opened at its own address it gets none of this.
// Each app has its own port, so one app's page can't read another's.
// Parts: pass.rs (passing one request on), page.rs (what's added to a page, and the page of an app that's down).
mod page;
mod pass;
#[cfg(test)]
mod tests;

use crate::base::serve::{Server, listen_free};
use crate::base::task::{Line, Shared, shared};
use crate::base::*;
use std::cell::{Cell, RefCell};
use std::collections::{BTreeSet, HashMap};

struct Running {
    port: Shared<Res<u16>>,
    server: Rc<RefCell<Option<Server>>>,
    dropped: Signal,
}
thread_local! {
    static RUNNING: RefCell<HashMap<String, Running>> = RefCell::default();
    static FROM: Cell<u16> = const { Cell::new(0) };
    static QUEUE: Line = Line::default();
    static TAKEN: RefCell<BTreeSet<u16>> = RefCell::default();
}

/// The port an app's page is shown through; its proxy is started the first time it's asked for. One is started at a
/// time (two apps asked for at once must not be given the same port), and each takes the next port that's free.
pub async fn proxy_port(app_url: &str) -> Res<u16> {
    if let Some(port) = RUNNING.with_borrow(|r| r.get(app_url).map(|p| p.port.clone())) {
        return port.await;
    }
    let (server, dropped, queue) = (Rc::new(RefCell::new(None)), Signal::new(), QUEUE.with(Line::clone));
    let (s, d, url) = (server.clone(), dropped.clone(), app_url.to_string());
    let port = shared(async move {
        queue
            .run(async move {
                let first = FROM.get();
                let (listener, p) = listen_free(first, 300).await?;
                FROM.set(p.saturating_add(1));
                TAKEN.with_borrow_mut(|t| t.insert(p));
                if !d.aborted() {
                    let url = Rc::new(url);
                    let handler: serve::Handler = Rc::new(move |req| {
                        let url = url.clone();
                        Box::pin(async move { pass::pass(&url, &req).await })
                    });
                    *s.borrow_mut() = Some(Server::start(listener, handler));
                }
                Ok(p)
            })
            .await
    });
    RUNNING.with_borrow_mut(|r| r.insert(app_url.to_string(), Running { port: port.clone(), server, dropped }));
    port.await
}
/// The ports the apps' pages are shown through (so a search for running apps doesn't take them for apps).
pub fn proxy_ports() -> Vec<u16> {
    TAKEN.with_borrow(|t| t.iter().copied().collect())
}
/// Where the app ports start (start: after the API's). An app taken out of the settings loses its port.
pub fn start_proxies(first: u16) {
    FROM.set(first);
}
pub fn drop_proxy(app_url: &str) {
    if let Some(p) = RUNNING.with_borrow_mut(|r| r.remove(app_url)) {
        p.dropped.abort("dropped");
        if let Some(s) = p.server.borrow_mut().take() {
            s.cut();
        }
    }
}
