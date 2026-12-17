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

struct Waiting {
    wish: Rc<Wish>,
    alone: bool,
    done: oneshot::Sender<Res<Vec<u8>>>,
    late: Option<Timer>,
}
struct Child {
    locked: Rc<Locked>,
    send: mpsc::UnboundedSender<Vec<u8>>,
}
#[derive(Default)]
struct Pics {
    child: Option<task::Shared<Result<Rc<Child>, Fail>>>,
    /// Which start it is: one that ends late says nothing of the next.
    run: u64,
    line: VecDeque<Waiting>,
    on: HashMap<u64, Waiting>,
    seq: u64,
    idle: Option<Timer>,
}
thread_local! {
    static ALL: RefCell<[Pics; 2]> = RefCell::default();
}
fn with<T>(whose: Whose, f: impl FnOnce(&mut Pics) -> T) -> T {
    ALL.with_borrow_mut(|a| f(&mut a[whose as usize]))
}
fn unreadable() -> Fail {
    Fail::new("That picture couldn't be read.")
}

/// Draws a small picture (a JPEG, or WebP when wished) in the locked pictures program. An error when it can't be read.
pub async fn draw(whose: Whose, wish: Wish) -> Res<Vec<u8>> {
    let (done, got) = oneshot::channel();
    with(whose, |p| p.line.push_back(Waiting { wish: Rc::new(wish), alone: false, done, late: None }));
    next(whose);
    got.await.unwrap_or_else(|_| Err(unreadable()))
}

fn next(whose: Whose) {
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
            let c = task::shared(start(whose));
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
fn end(whose: Whose, id: u64) -> Option<Waiting> {
    let w = with(whose, |p| p.on.remove(&id))?;
    if let Some(t) = &w.late {
        t.stop();
    }
    go(async move { next(whose) });
    Some(w)
}

async fn start(whose: Whose) -> Result<Rc<Child>, Fail> {
    let run = with(whose, |p| {
        p.run += 1;
        p.run
    });
    let got = start_locked(Program::Pictures, LockOpts { memory: 512 }).await;
    let locked = match got {
        Ok(l) => l,
        Err(e) => {
            with(whose, |p| p.child = None);
            return Err(e);
        }
    };
    let Some((mut input, mut output)) = locked.pipes() else {
        locked.kill();
        with(whose, |p| p.child = None);
        return Err(unreadable());
    };
    let (send, mut queue) = mpsc::unbounded_channel::<Vec<u8>>();
    go(async move {
        while let Some(f) = queue.recv().await {
            if input.write_all(&f).await.is_err() {
                break;
            }
        }
    });
    let l2 = locked.clone();
    go(async move {
        // Its answers, as they come.
        while let Ok((head, body)) = read(&mut output).await {
            let m: Value = serde_json::from_slice(&head).unwrap_or_default();
            let Some(w) = end(whose, m["id"].as_u64().unwrap_or(0)) else { continue };
            let got = match m["error"].as_str() {
                None => Ok(body),
                Some(e) => Err(Fail::new(if e.is_empty() { "That picture couldn't be read." } else { e })),
            };
            let _ = w.done.send(got);
        }
        l2.kill();
        l2.ended().await;
        down(whose, run);
    });
    Ok(Rc::new(Child { locked, send }))
}
async fn read(from: &mut tokio::process::ChildStdout) -> std::io::Result<(Vec<u8>, Vec<u8>)> {
    let n = from.read_u32_le().await? as usize;
    let mut head = vec![0; n.min(1 << 20)];
    from.read_exact(&mut head).await?;
    let n = from.read_u32_le().await? as usize;
    let mut body = vec![0; n.min(256 << 20)];
    from.read_exact(&mut body).await?;
    Ok((head, body))
}

/// It went down (or was ended): those it was making go again, each alone, or fail when they were alone already.
fn down(whose: Whose, run: u64) {
    let was = with(whose, |p| {
        if p.run != run {
            return vec![];
        }
        p.child = None;
        let mut was: Vec<(u64, Waiting)> = p.on.drain().collect();
        was.sort_by_key(|w| w.0);
        was
    });
    let n = was.len();
    let mut again = vec![];
    for (_, mut w) in was {
        if let Some(t) = w.late.take() {
            t.stop();
        }
        if w.alone || n == 1 {
            let _ = w.done.send(Err(unreadable()));
        } else {
            w.alone = true;
            again.push(w);
        }
    }
    with(whose, |p| {
        for w in again.into_iter().rev() {
            p.line.push_front(w);
        }
    });
    next(whose);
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
