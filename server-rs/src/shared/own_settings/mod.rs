// The settings a chat may read and change for the person (server/own/settings/: settings_read, setting_change,
// download_part), in one table: each one's id, its title as Settings shows it, where in Settings it is, where it's
// kept, what it may be, and how risky a change is. The page (src/ownSettings.ts) sets and reports the ones kept in
// the browser by the same ids.
//
// NEVER is the guard: what no model is offered, in any mode, whatever it asks (keys, sign-ins, accounts, addresses
// that carry keys or could send chats elsewhere, and everything that weakens the asking or the safety rules). A
// request for one is answered with where in Settings the person does it themselves. `table_problems` says when an
// entry of SETTINGS reaches into one of those (the server refuses to offer a table that has any).
mod types;
pub use types::*;

/// The whole table, in the order Settings shows it.
pub fn settings() -> &'static [SettingDef] {
    todo!()
}
/// The browser-kept ones' ids (what the page reports with each turn).
pub fn browser_ids() -> &'static [&'static str] {
    todo!()
}
pub fn never() -> &'static [NeverDef] {
    todo!()
}
pub fn left_out() -> &'static [LeftOut] {
    todo!()
}
/// Where a forbidden thing is done by the person, said to the model.
pub fn never_answer(n: &NeverDef) -> String {
    format!("That is never done by a chat ({}). The user can do it themselves in Settings → {}.", n.why, n.place)
}
/// What's wrong with the table (empty: nothing).
pub fn table_problems(table: &[SettingDef]) -> Vec<String> {
    let _ = table;
    todo!()
}
/// The value as Settings says it ("128k", "On", "Female voice 1").
pub fn say_value(s: &SettingDef, v: Option<&serde_json::Value>) -> String {
    let _ = (s, v);
    todo!()
}
