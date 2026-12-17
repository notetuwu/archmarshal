// Game mode's doing: what leaves the graphics card while a game runs (a model answering is let finish, or its chats
// stopped), and Strata's model put back once the game is over. Its state is kept here, in `S`.
use super::look::Game;
use crate::base::*;
use crate::gamestate::{card_held, change, game_mode};
use crate::local::Loaded;
use crate::shared::projects::RunState;
use crate::store::{data, read_settings};
use std::cell::RefCell;

/// How long after a game is gone the model comes back: a crash or a quick restart doesn't load it for nothing.
pub const AFTER_MS: i64 = 30_000;

/// What leaves the card and comes back; tests put their own in (`set_card`).
#[derive(Clone)]
pub struct Card {
    pub loaded: Rc<dyn Fn() -> Soon<Vec<Loaded>>>,
    pub in_use: Rc<dyn Fn(Loaded) -> Soon<String>>,
    pub unload: Rc<dyn Fn(Loaded) -> Soon<Res>>,
    pub stop_chats: Rc<dyn Fn(String)>,
    /// ("last": the one Strata ran last, when Archmarshal was started while the game ran.)
    pub load: Rc<dyn Fn(String) -> Soon<Res>>,
}
fn real() -> Card {
    Card {
        loaded: Rc::new(|| Box::pin(crate::local::loaded_local())),
        in_use: Rc::new(|l| Box::pin(async move { crate::local::in_use(&l).await })),
        unload: Rc::new(|l| Box::pin(async move { crate::local::unload(&l).await })),
        stop_chats: Rc::new(|provider| {
            for r in crate::runs::run_states() {
                let busy = matches!(r.state, RunState::Working | RunState::Waiting);
                if busy && r.model.as_deref().is_some_and(|m| m.starts_with(&format!("{provider}::"))) {
                    crate::runs::stop_run(&r.chat_id);
                }
            }
        }),
        load: Rc::new(|m| {
            Box::pin(async move {
                if m == "last" {
                    crate::strata::ensure_strata().await;
                    Ok(())
                } else {
                    crate::strata::strata_ready(&m, None).await
                }
            })
        }),
    }
}
thread_local! {
    static CARD: RefCell<Option<Card>> = const { RefCell::new(None) };
    pub(super) static S: RefCell<State> = RefCell::default();
}
fn card() -> Card {
    CARD.with_borrow_mut(|c| c.get_or_insert_with(real).clone())
}
#[cfg(test)]
pub fn set_card(c: Card) {
    CARD.set(Some(c));
}

/// What game mode saw and is doing: the game, whether it was switched on by hand, since when, when the game went, what a
/// model is waited for.
#[derive(Default)]
pub struct State {
    pub game: Option<Game>,
    pub by_hand: bool,
    pub since: i64,
    pub gone_at: i64,
    pub wait: String,
    pub freeing: bool,
    pub looked: bool,
}
pub fn s<T>(f: impl FnOnce(&mut State) -> T) -> T {
    S.with_borrow_mut(f)
}

fn file() -> std::path::PathBuf {
    data().join("game-mode.json")
}
/// Strata's model that was taken off the card, to be put back: kept on disk, as Archmarshal may be started again meanwhile.
pub fn read_back() -> String {
    let v: Option<Value> = files::read_json(&file());
    v.and_then(|v| v.get("back").and_then(Value::as_str).map(String::from)).unwrap_or_default()
}
fn keep_back(back: &str) {
    // (On failure it isn't put back.)
    if back.is_empty() {
        let _ = std::fs::remove_file(file());
    } else {
        let _ = std::fs::write(file(), js::json(&json!({ "back": back })));
    }
}

async fn free() {
    if s(|s| std::mem::replace(&mut s.freeing, true)) {
        return;
    }
    let c = card();
    s(|s| s.wait.clear());
    for l in (c.loaded)().await {
        if !card_held() {
            break;
        }
        let why = (c.in_use)(l.clone()).await;
        if !why.is_empty() {
            if read_settings().games.stop {
                (c.stop_chats)(l.provider_id.clone());
            }
            s(|s| s.wait = format!("{} {why}", l.model));
            continue;
        }
        match (c.unload)(l.clone()).await {
            Ok(()) => {
                let name = game_mode().name;
                println!(
                    "Game mode: {} left the graphics card ({}).",
                    l.model,
                    if name.is_empty() { "by hand" } else { &name }
                );
                if l.provider_id == "strata" {
                    keep_back(&l.model);
                }
            }
            Err(e) => s(|s| s.wait = e.message.clone()),
        }
    }
    s(|s| s.freeing = false);
}
/// Puts Strata's model back, unless something else was loaded meanwhile.
pub async fn put_back() {
    let back = read_back();
    if back.is_empty() {
        return;
    }
    keep_back("");
    let c = card();
    if !(c.loaded)().await.is_empty() {
        return;
    }
    if let Err(e) = (c.load)(back.clone()).await {
        eprintln!("Game mode: {back} couldn't be loaded again: {}", e.message);
    }
}

/// One look's outcome (also by hand, and for the tests: `now`).
pub async fn seen(found: Option<Game>, now: i64) {
    let by_hand = s(|s| {
        s.looked = true;
        s.game = found.clone();
        s.by_hand
    });
    if found.is_some() || by_hand {
        s(|s| s.gone_at = 0);
        if !game_mode().on {
            change(|m| {
                m.on = true;
                m.anyway = false;
            });
            s(|s| s.since = now);
        }
        change(|m| m.name = found.map(|f| f.name).unwrap_or_default());
        if card_held() {
            free().await;
        }
    } else if game_mode().on {
        let gone = s(|s| {
            if s.gone_at == 0 {
                s.gone_at = now;
            }
            s.gone_at
        });
        if now - gone >= AFTER_MS {
            over().await;
        }
    } else if !read_back().is_empty() {
        put_back().await;
    }
}
pub async fn over() {
    change(|m| {
        m.on = false;
        m.name.clear();
        m.anyway = false;
    });
    s(|s| {
        s.gone_at = 0;
        s.since = 0;
        s.wait.clear();
    });
    put_back().await;
}
/// On or off by hand. Off while a game runs: the model is loaded all the same, until the next game.
pub async fn by_hand(on: bool) {
    s(|s| s.by_hand = on);
    if on {
        change(|m| m.anyway = false);
        let game = s(|s| s.game.clone());
        return seen(game, js::now()).await;
    }
    if !game_mode().on {
        return;
    }
    if s(|s| s.game.is_some()) {
        return anyway().await;
    }
    over().await;
}
pub async fn anyway() {
    if !card_held() {
        return;
    }
    change(|m| m.anyway = true);
    s(|s| s.wait.clear());
    put_back().await;
}
/// Strata's last model was to start with Archmarshal, but the card is held: it's loaded after the game.
pub fn after_game() {
    if read_back().is_empty() {
        keep_back("last");
    }
}
