// The app protocol, version 1: what an app speaks so the portal can use it. Everything is plain HTTP and JSON on
// the app's own server; nothing here is specific to any one app. docs/apps.md explains it with an example.
//
//   GET  <app>/api/portal/manifest            who the app is, its tools, what it would like from the portal
//   POST <app>/api/portal/tools/<tool name>   run a tool: { args, context } in, a ToolResult out (or lines of
//                                              progress and then the result, see ToolLine)
//
// The portal reaches an app's server with two headers added, x-portal-url and x-portal-token: with them the app can
// ask the portal for what it was granted (GET <portal>/api/share/ai). When the app has a page, the portal shows it
// in a frame through itself, with `window.__PORTAL__` set and its colours as CSS variables (see Injected).
//
// manifest.ts: the manifest, tools and their results; cards.ts: cards; page.ts: the app's page inside the portal;
// clean.ts: reading a manifest.
export { cleanView, PROTOCOL } from "./manifest";
export type { Launch, Manifest, PortalView, ToolContext, ToolLine, ToolResult, ToolSpec } from "./manifest";
export type { Action, Card, CardMap, Chip, Row, Tone } from "./cards";
export { ICONS, THEME_VARS } from "./page";
export type { Injected } from "./page";
export { cleanManifest } from "./clean";
