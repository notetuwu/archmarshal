// The app's page inside the portal: what is put into it, the theme's variables, the icons a manifest can use.

/** What the portal puts into an app's page when it shows it (and into nothing else: opened at its own address the app
 *  never sees it): `window.__PORTAL__`, and a <style id="portal-theme"> that sets the CSS variables below on :root.
 *
 *  Messages to the page (window "message" events from the parent):
 *    { type: "portal-theme", css, scheme }   the look changed: put `css` into #portal-theme
 *    { type: "portal-open", target }          show this (the `target` of an "open" action or a tool's `open`)
 *    { type: "portal-refresh" }               the app's data was changed from the chat: read it again
 *  Messages from the page (parent.postMessage):
 *    { type: "portal-app-ready" }             the page is up (the portal then sends the theme and any pending target)
 *    { type: "portal-open-settings" }         show the portal's settings (where the app's own model settings would be)
 *    { type: "portal-view", view }           what the page shows now (PortalView), whenever that changes */
export interface Injected {
  name: string;
  scheme: "light" | "dark";
  /** What the person granted this app. */ grants: { models: boolean; gmail: boolean; drive: boolean; cloud: boolean };
}
export const THEME_VARS = [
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

/** Icon names a manifest can use. */
export const ICONS = [
  "map",
  "mail",
  "wallet",
  "file",
  "folder",
  "calendar",
  "image",
  "music",
  "book",
  "chart",
  "home",
  "cart",
  "heart",
  "code",
  "bot",
  "globe",
  "camera",
  "clock",
  "users",
  "box",
];
