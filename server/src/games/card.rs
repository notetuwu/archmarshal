// What leaves the graphics card and comes back while a game runs: the models on this computer, the chats at work with
// them, and Strata's model loaded again. Tests put their own in (`set_card`).
use crate::base::*;
use crate::local::Loaded;
use crate::shared::projects::RunState;
use std::cell::RefCell;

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
                if let Some(pack) = m.strip_prefix("basalt::") {
                    crate::basalt::basalt_ready(pack, None).await
                } else if m == "last" {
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
}
pub fn card() -> Card {
    CARD.with_borrow_mut(|c| c.get_or_insert_with(real).clone())
}
#[cfg(test)]
pub fn set_card(c: Card) {
    CARD.set(Some(c));
}
