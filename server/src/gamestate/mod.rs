// Whether game mode holds the graphics card free (games/ decides it). Apart and with nothing imported, so what starts
// models (strata/, local/) can ask without a circle.
use std::cell::RefCell;

#[derive(Clone, Debug, Default)]
pub struct GameMode {
    pub on: bool,
    pub name: String,
    /// "Load anyway": models may load though a game runs.
    pub anyway: bool,
}
thread_local! {
    static MODE: RefCell<GameMode> = RefCell::default();
}
pub fn game_mode() -> GameMode {
    MODE.with_borrow(Clone::clone)
}
pub fn set_game_mode(m: GameMode) {
    MODE.set(m);
}
/// Changes a part of it.
pub fn change(f: impl FnOnce(&mut GameMode)) {
    MODE.with_borrow_mut(f);
}
/// No model is loaded onto the card now.
pub fn card_held() -> bool {
    MODE.with_borrow(|m| m.on && !m.anyway)
}
pub fn held_words(model: &str) -> String {
    let name = MODE.with_borrow(|m| m.name.clone());
    let name = if name.is_empty() { String::new() } else { format!(" ({name})") };
    format!(
        "Game mode is on{name}, so {model} isn't loaded. Choose \"Load anyway\" above the message box, pick an online model, or wait until the game is closed."
    )
}
