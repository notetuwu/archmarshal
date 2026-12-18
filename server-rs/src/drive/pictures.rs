// Pictures made small for Drive (thumb.rs) and the wallpaper, in a locked program of their own (pictures_main.rs): it
// gets a picture's bytes and gives back a JPEG, and can read and write nothing of this computer. One for the owner and
// one for guests, so that nothing a guest uploads and looks at holds up the owner's own pictures. Started when a
// picture is first asked for, ended after a minute with nothing to do.
//
// A picture that takes the program down, or takes too long, takes only itself: those that were being made beside it
// are made again, each alone, so the one at fault fails by itself.
use super::draw::Job;
use super::pictures_main::frame;
use crate::base::*;
use crate::locked::{LockOpts, Locked, Program, start_locked};
use std::cell::RefCell;
use std::collections::{HashMap, VecDeque};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::{mpsc, oneshot};

/// A picture of more pixels than this isn't drawn: it's unpacked whole in memory. A phone's largest photos fit.
pub const PIXELS_MAX: u64 = 120_000_000;
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Whose {
    Owner,
    Guests,
}
/// A small picture to make of a big one.
#[derive(Clone, Debug, Default)]
pub struct Wish {
    pub bytes: Vec<u8>,
    pub heic: bool,
    pub side: u32,
    pub square: bool,
    pub webp: bool,
}
const AT_ONCE: usize = 4;
const IDLE: u64 = 60_000;
/// How long one picture may take. HEIC is slow.
const SECONDS: u64 = 20;
const HEIC_MS: u64 = 120_000;

pub(super) struct Waiting {
    pub(super) wish: Rc<Wish>,
    pub(super) alone: bool,
    pub(super) done: oneshot::Sender<Res<Vec<u8>>>,
    pub(super) late: Option<Timer>,
}
pub(super) struct Child {
    pub(super) locked: Rc<Locked>,
    pub(super) send: mpsc::UnboundedSender<Vec<u8>>,
}
#[derive(Default)]
pub(super) struct Pics {
    pub(super) child: Option<task::Shared<Result<Rc<Child>, Fail>>>,
    /// Which start it is: one that ends late says nothing of the next.
    pub(super) run: u64,
    pub(super) line: VecDeque<Waiting>,
    pub(super) on: HashMap<u64, Waiting>,
    pub(super) seq: u64,
    pub(super) idle: Option<Timer>,
}
thread_local! {
    static ALL: RefCell<[Pics; 2]> = RefCell::default();
}
pub(super) fn with<T>(whose: Whose, f: impl FnOnce(&mut Pics) -> T) -> T {
    ALL.with_borrow_mut(|a| f(&mut a[whose as usize]))
}
pub(super) fn unreadable() -> Fail {
    Fail::new("That picture couldn't be read.")
}

/// Draws a small picture (a JPEG, or WebP when wished) in the locked pictures program. An error when it can't be read.
pub async fn draw(whose: Whose, wish: Wish) -> Res<Vec<u8>> {
    let (done, got) = oneshot::channel();
    with(whose, |p| p.line.push_back(Waiting { wish: Rc::new(wish), alone: false, done, late: None }));
    next(whose);
    got.await.unwrap_or_else(|_| Err(unreadable()))
}

pub(super) fn next(whose: Whose) {
    let mut handed = vec![];
    with(whose, |p| {
        if let Some(t) = p.idle.take() {
            t.stop();
        }
        while !p.line.is_empty() && p.on.len() < AT_ONCE {
            // (One that's made again goes alone.)
            if !p.on.is_empty() && (p.line[0].alone || p.on.values().any(|w| w.alone)) {
                return;
            }
            let w = p.line.pop_front().expect("one in line");
            p.seq += 1;
            handed.push(p.seq);
            p.on.insert(p.seq, w);
        }
        if p.on.is_empty() {
            p.idle = Some(after(IDLE, move || {
                go(stop(whose));
            }));
        }
    });
    for id in handed {
        go(hand(whose, id));
    }
}

async fn hand(whose: Whose, id: u64) {
    let child = with(whose, |p| p.child.clone());
    let child = match child {
        Some(c) => c,
        None => {
            let c = task::shared(super::pictures_run::start(whose));
            with(whose, |p| p.child = Some(c.clone()));
            c
        }
    };
    let child = match child.await {
        Ok(c) => c,
        Err(e) => {
            if let Some(w) = end(whose, id) {
                let _ = w.done.send(Err(e));
            }
            return;
        }
    };
    // (It went down meanwhile: in line again.)
    let Some(wish) = with(whose, |p| p.on.get(&id).map(|w| w.wish.clone())) else { return };
    let locked = child.locked.clone();
    let late = after(if wish.heic { HEIC_MS } else { SECONDS * 1500 }, move || locked.kill());
    with(whose, |p| p.on.get_mut(&id).map(|w| w.late = Some(late)));
    let job = Job {
        id,
        heic: wish.heic,
        side: wish.side,
        square: wish.square,
        pixels: PIXELS_MAX,
        seconds: SECONDS,
        webp: wish.webp,
    };
    if child.send.send(frame(js::json(&job).as_bytes(), &wish.bytes)).is_err() {
        child.locked.kill();
    }
}

/// One is over: out of the list, and the next ones go.
pub(super) fn end(whose: Whose, id: u64) -> Option<Waiting> {
    let w = with(whose, |p| p.on.remove(&id))?;
    if let Some(t) = &w.late {
        t.stop();
    }
    go(async move { next(whose) });
    Some(w)
}

/// Ends the program (by itself it ends after a minute with nothing to do, and with Archmarshal).
pub async fn stop(whose: Whose) {
    let c = with(whose, |p| p.child.clone());
    if let Some(Ok(c)) = match c {
        Some(c) => Some(c.await),
        None => None,
    } {
        c.locked.kill();
        c.locked.ended().await;
    }
}
