// Game mode (Settings → Local models → Game mode): while a game runs, the models on this computer leave the graphics
// card, and Strata's comes back once the game is over.
//
// What is a game: what Steam says is running, a program Windows itself noted as a game (its GameConfigStore, which the
// Game Bar keeps), and the programs the person added. Never one they said isn't a game. Only which programs run is
// looked at, never a game itself, every few seconds, asked of Windows directly (look.rs, win.rs).
//
// A model that is answering is let finish first, or stopped when Settings says so. While the card is held nothing loads a
// model by itself (gamestate: strata, local ask); "Load anyway" lets it, until that game is over.
//
//   GET  /api/games          → what game mode is doing
//   GET  /api/games/running  → the programs with a window, to add one from
//   POST /api/games/now      { on } → by hand, whatever runs
//   POST /api/games/anyway   → load the model though the game runs
//
// Parts: look.rs (which game runs), mode.rs (what leaves the card and comes back); here the looking is kept going and
// the routes answered.
mod card;
mod look;
mod mode;
#[cfg(windows)]
mod registry;
#[cfg(test)]
mod tests;
#[cfg(windows)]
pub(crate) mod win;

use crate::base::*;
use crate::gamestate::{card_held, game_mode};
use crate::store::read_settings;
pub use look::{Game, Program, WIN, line_of, running, watch};
pub use mode::{AFTER_MS, after_game, anyway, by_hand, seen};
use mode::{over, put_back, read_back, s};
use std::cell::RefCell;

// ---- Running it --------------------------------------------------------------------------------------------------------

#[derive(Default)]
struct Looking {
    stop: Option<Box<dyn Fn()>>,
    started: Option<String>,
    retry_at: i64,
}
thread_local! {
    static LOOKING: RefCell<Looking> = RefCell::default();
}
/// Looks, or stops looking, as Settings says now.
pub fn keep_looking() {
    let g = read_settings().games.clone();
    let want = if WIN && g.on { js::json(&(&g.extra, &g.not)) } else { String::new() };
    let same = LOOKING.with_borrow(|l| {
        l.started.as_deref() == Some(want.as_str()) && (l.stop.is_some() || want.is_empty() || js::now() < l.retry_at)
    });
    if same {
        return;
    }
    let old = LOOKING.with_borrow_mut(|l| {
        l.started = Some(want.clone());
        l.stop.take()
    });
    if let Some(stop) = old {
        stop();
    }
    if want.is_empty() {
        // (Not looking, or not any more: what it did by itself is over. What was left to put back from before is put back.)
        let by_hand = s(|s| {
            s.looked = true;
            s.game = None;
            s.by_hand
        });
        if !by_hand {
            go(async { if game_mode().on { over().await } else { put_back().await } });
        }
        return;
    }
    let tell = Rc::new(|found: Option<Game>| {
        go(seen(found, js::now()));
    });
    // (It ended by itself: tried again in half a minute.)
    let gone = Rc::new(|| {
        LOOKING.with_borrow_mut(|l| {
            l.stop = None;
            l.retry_at = js::now() + 30_000;
        });
        s(|s| s.looked = true);
    });
    let stop = watch(g.extra, g.not, tell, gone);
    LOOKING.with_borrow_mut(|l| l.stop = Some(Box::new(stop)));
}
pub fn start_games() {
    // (Strata's own work from the start is begun here too: the server's start has no call of its own for it.)
    crate::strata::start_strata();
    keep_looking();
    every(5000, keep_looking);
}
/// Stops looking (the program ends).
pub fn end_all() {
    if let Some(stop) = LOOKING.with_borrow_mut(|l| l.stop.take()) {
        stop();
    }
}
/// The first look is done (or takes too long): models may start by themselves, if the card isn't held.
pub async fn first_look() {
    for _ in 0..40 {
        if s(|s| s.looked) {
            break;
        }
        sleep(200).await;
    }
}

fn state() -> Value {
    let m = game_mode();
    let (key, by_hand, since, ending, wait) = s(|s| {
        let key = s.game.as_ref().map(|g| g.key.clone()).unwrap_or_default();
        (key, s.by_hand, s.since, s.gone_at != 0, s.wait.clone())
    });
    json!({
        "supported": WIN,
        "on": m.on,
        "held": card_held(),
        "name": m.name,
        "key": key,
        "byHand": by_hand,
        "since": since,
        "ending": ending,
        "waiting": if card_held() { wait } else { String::new() },
        "back": read_back(),
    })
}
/// Starts work that goes on by itself and lets it run up to its first wait, as a JavaScript `void f()` does.
async fn begin(work: impl Future<Output = ()> + 'static) {
    go(work);
    tokio::task::yield_now().await;
}
/// /api/games and below.
pub async fn handle_games(req: &Rc<Req>) -> Handled {
    let p = req.path();
    if p != "/api/games" && !p.starts_with("/api/games/") {
        return Ok(None);
    }
    match (req.method(), p) {
        ("GET", "/api/games") => reply::reply(200, &state()),
        ("GET", "/api/games/running") => reply::reply(200, &running().await),
        ("POST", "/api/games/now") => {
            let on = req.json().await?.get("on") == Some(&Value::Bool(true));
            begin(by_hand(on)).await;
            reply::reply(200, &state())
        }
        ("POST", "/api/games/anyway") => {
            begin(anyway()).await;
            reply::reply(200, &state())
        }
        _ => reply::reply(404, &json!({ "error": "Not found" })),
    }
}
