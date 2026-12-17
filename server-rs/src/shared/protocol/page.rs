// The app's page inside the portal: what is put into it, the theme's variables, the icons a manifest can use.
//
// Messages to the page (window "message" events from the parent):
//   { type: "portal-theme", css, scheme }   the look changed: put `css` into #portal-theme
//   { type: "portal-open", target }          show this (the `target` of an "open" action or a tool's `open`)
//   { type: "portal-refresh" }               the app's data was changed from the chat: read it again
// Messages from the page (parent.postMessage):
//   { type: "portal-app-ready" }             the page is up (the portal then sends the theme and any pending target)
//   { type: "portal-open-settings" }         show the portal's settings
//   { type: "portal-view", view }            what the page shows now (PortalView), whenever that changes
use crate::shared::types::Grants;
use serde::{Deserialize, Serialize};

str_enum! {
    pub enum Scheme { Dark = "dark", Light = "light" }
}
/// What the portal puts into an app's page when it shows it: `window.__PORTAL__`, and a <style id="portal-theme">
/// that sets the CSS variables below on :root.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Injected {
    pub name: String,
    pub scheme: Scheme,
    /// What the person granted this app.
    pub grants: Grants,
}
pub const THEME_VARS: &[&str] = &[
    "--bg",
    "--sidebar",
    "--panel",
    "--field",
    "--bg-solid",
    "--sidebar-solid",
    "--panel-solid",
    "--field-solid",
    "--glass",
    "--ink",
    "--muted",
    "--line",
    "--line-strong",
    "--hover",
    "--accent",
    "--accent-ink",
    "--accent-soft",
    "--ok",
    "--ok-soft",
    "--warn",
    "--focus",
    "--shadow",
    "--shadow-pop",
    "--radius",
    "--radius-lg",
    "--radius-box",
    "--control-h",
    "--pad",
    "--font",
    "--font-size",
];
/// Icon names a manifest can use.
pub const ICONS: &[&str] = &[
    "map", "mail", "wallet", "file", "folder", "calendar", "image", "music", "book", "chart", "home", "cart", "heart",
    "code", "bot", "globe", "camera", "clock", "users", "box",
];
