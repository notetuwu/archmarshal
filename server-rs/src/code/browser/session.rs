// A chat's browser: got (started when needed), one call at a time, closed; and the pages it opened lately.
use super::processes::end;
use super::start::{broken, cannot, start};
use super::state::{BROWSERS, Browser, IDLE, OPENED, STARTING, says};
use crate::base::task::shared;
use crate::base::{Res, after};
use std::future::Future;
use std::rc::Rc;

/// The chat's browser, started if it isn't running. Each call sets its three idle minutes anew.
async fn get(chat_id: &str, make: bool) -> Res<Rc<Browser>> {
    let running = BROWSERS.with_borrow(|all| all.get(chat_id).cloned()).filter(|b| !b.gone());
    let b = match running {
        Some(b) => b,
        None => {
            if !make {
                if let Some((why, _)) = broken() {
                    return Err(cannot(&why));
                }
                return Err(says(
                    "No page is open yet. Open one first with browser_open (for example browser_open {\"url\": \"http://localhost:3000\"}).",
                ));
            }
            let job = STARTING.with_borrow_mut(|s| s.get(chat_id).cloned());
            let job = job.unwrap_or_else(|| {
                let id = chat_id.to_string();
                let job = shared(async move {
                    let r = start(&id).await;
                    STARTING.with_borrow_mut(|s| s.remove(&id));
                    r
                });
                STARTING.with_borrow_mut(|s| s.insert(chat_id.to_string(), job.clone()));
                job
            });
            job.await?
        }
    };
    let mine = b.clone();
    let idle = after(IDLE, move || end(&mine, false));
    if let Some(old) = b.s.borrow_mut().idle.replace(idle) {
        old.stop();
    }
    Ok(b)
}
/// Runs one call on the chat's browser, after the ones before it.
pub async fn with<T, F: Future<Output = Res<T>>>(
    chat_id: &str,
    make: bool,
    run: impl FnOnce(Rc<Browser>) -> F,
) -> Res<T> {
    let b = get(chat_id, make).await?;
    let line = b.line.clone();
    line.run(run(b)).await
}

/// Ends that chat's browser.
pub fn close_browser(chat_id: &str) {
    if let Some(b) = BROWSERS.with_borrow(|all| all.get(chat_id).cloned()) {
        end(&b, false);
    }
}
/// Ends every browser at once, with the server (their folders are swept away by the next start).
pub fn end_all() {
    let all: Vec<Rc<Browser>> = BROWSERS.with_borrow(|all| all.values().cloned().collect());
    for b in all {
        end(&b, true);
    }
}

/// The pages this chat's browser opened lately (newest first, without duplicates), so the loop can check them after a
/// round.
pub fn pages_of(chat_id: &str) -> Vec<String> {
    OPENED.with_borrow(|o| o.get(chat_id).cloned().unwrap_or_default())
}
