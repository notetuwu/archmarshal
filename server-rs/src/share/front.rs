// The share server's front as a process of its own, seen from Archmarshal's side: Archmarshal listens on the port
// (127.0.0.1 only) and hands each connection's bytes over the pipes to the front (wire/), which can open no connection
// itself; it answers what the front asks (desk/), and keeps it running: one that ends by itself or hangs is started again
// on the same port. The front holds nothing of the disk (every file is opened by the desk, for the request in hand), so
// when the shares change nothing has to be handed over again: renew_front has nothing left to do.
use super::front_port::{bind, close_port, listen};
use super::front_start::{Front, start_front};
use super::mail::base_for;
use crate::base::task::Line;
use crate::base::*;
use std::cell::{Cell, RefCell};

thread_local! {
    static NOW: RefCell<Option<Rc<Front>>> = const { RefCell::new(None) };
    static PORT: Cell<u16> = const { Cell::new(0) };
    static HERE: Cell<bool> = const { Cell::new(false) };
    static BEAT: RefCell<Option<Timer>> = const { RefCell::new(None) };
    static RETRY: RefCell<Option<Timer>> = const { RefCell::new(None) };
    static FALLS: Cell<u32> = const { Cell::new(0) };
    /// One change at a time: started, started again, ended.
    static LINE: Line = Line::default();
}
fn line() -> Line {
    LINE.with(Clone::clone)
}
fn stop(t: &'static std::thread::LocalKey<RefCell<Option<Timer>>>) {
    if let Some(t) = t.take() {
        t.stop();
    }
}

/// Keeps an eye on the one that answers now: ended by itself, it's started again (later each time it keeps falling).
fn watch(f: Rc<Front>) {
    let began = js::now();
    f.tell(json!({ "do": "base", "base": base_for() }));
    go(async move {
        f.over.wait().await;
        let mine = NOW.with_borrow(|n| n.as_ref().is_some_and(|n| Rc::ptr_eq(n, &f)));
        if !mine {
            return;
        }
        NOW.set(None);
        FALLS.set(if js::now() - began > 10 * 60_000 { 1 } else { FALLS.get() + 1 });
        eprintln!("[share] The share server's process ended by itself; starting it again.");
        again();
    });
}
fn again() {
    let ms = 60_000.min(250 * 2u64.pow(FALLS.get().min(9)));
    let t = after(ms, || {
        go(async {
            let r = line()
                .run(async {
                    if NOW.with_borrow(Option::is_some) || PORT.get() == 0 {
                        return Ok(());
                    }
                    let f = start_front(HERE.get()).await?;
                    // (Stopped meanwhile.)
                    if PORT.get() == 0 {
                        f.end().await;
                        return Ok(());
                    }
                    NOW.set(Some(f.clone()));
                    watch(f);
                    Ok::<_, Fail>(())
                })
                .await;
            if let Err(e) = r {
                eprintln!("[share] {}", e.message);
                FALLS.set(FALLS.get() + 1);
                again();
            }
        });
    });
    if let Some(old) = RETRY.replace(Some(t)) {
        old.stop();
    }
}

/// Starts the front, listening on `from` or the first free port after it: the port. `here`: the front runs in this
/// process, over pipes in memory (tests).
pub async fn open_front(from: u16, here: bool) -> Res<u16> {
    line()
        .run(async {
            if NOW.with_borrow(Option::is_some) {
                return Ok(PORT.get());
            }
            stop(&RETRY);
            HERE.set(here);
            let f = start_front(here).await?;
            let l = match bind(from).await {
                Ok(l) => l,
                Err(e) => {
                    f.end().await;
                    return Err(e);
                }
            };
            let port = l.local_addr()?.port();
            PORT.set(port);
            NOW.set(Some(f.clone()));
            FALLS.set(0);
            watch(f);
            listen(l);
            // (One that hangs is ended, and so started again. Not after the computer slept: it's asked first.)
            let silent = Cell::new(0);
            let beat = every(10_000, move || {
                let Some(now) = NOW.with_borrow(Clone::clone) else { return };
                silent.set(if js::now() - now.heard.get() > 12_000 { silent.get() + 1 } else { 0 });
                if silent.get() > 3 {
                    silent.set(0);
                    now.kill();
                } else {
                    now.tell(json!({ "do": "ping" }));
                }
            });
            if let Some(old) = BEAT.replace(Some(beat)) {
                old.stop();
            }
            Ok(port)
        })
        .await
}

/// The shared folders may have changed. (The front reads nothing by itself, so there's nothing to hand over.)
pub fn renew_front() {}

/// The public address has changed: the front checks where a request comes from by it.
pub fn tell_base() {
    if let Some(f) = NOW.with_borrow(Clone::clone) {
        f.tell(json!({ "do": "base", "base": base_for() }));
    }
}

fn cut_all() {
    stop(&BEAT);
    stop(&RETRY);
    close_port();
}
/// Ends it, at once: the port is closed, every connection cut, uploads under way dropped.
pub async fn close_front() {
    // (Those first, not after what's in line: this is what Pause does.)
    cut_all();
    let was = NOW.take();
    PORT.set(0);
    if let Some(f) = &was {
        f.kill();
    }
    line()
        .run(async {
            if let Some(f) = was {
                f.end().await;
            }
            // (One started while this waited its turn.)
            if let Some(late) = NOW.take() {
                PORT.set(0);
                cut_all();
                late.end().await;
            }
        })
        .await
}

/// The front's process ids (tests).
pub fn front_pids() -> Vec<u32> {
    NOW.with_borrow(|n| n.as_ref().and_then(|f| f.pid()).into_iter().collect())
}
/// The front now (tests: to make it fall).
pub fn front_now() -> Option<Rc<Front>> {
    NOW.with_borrow(Clone::clone)
}
