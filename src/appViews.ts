// What the apps' pages show in this window, and which app is in front. A page tells the portal what it shows with
// { type: "portal-view", view } (docs/apps.md, "What is on screen"); App.tsx keeps the latest per app here, and says
// which app is in front. Every turn and every button's call carries both (`screen`), so the model knows what "that
// one" means in the app the person is looking at, and an app's tool gets its own page's view as `context.view`. Kept
// for this window only: another window shows other things.
//
// And where the person is in Archmarshal (`where`): a chat, a project (its chat or file in front), an app, Mail,
// Search, with Settings or the terminal open over it; and where they were before a chat last took them somewhere
// (`back`), so "go back" means something. App.tsx, ProjectView.tsx and Settings.tsx say it as it changes.
import { cleanView, type PortalView } from "../shared/protocol";
import type { Where } from "../shared/types";

const views: Record<string, PortalView> = {};
let front = "";
let where: Where | null = null,
  back: Where | null = null;
/** What a project's page says is in front in it (its id; the chat's id and title, "" for its Overview; a file). */
let inProject: { id: string; chat?: { id: string; title: string }; file?: string } | null = null;
/** What's open over the page, and the words in Search's field. */
let settings = "",
  terminal = false,
  searchWords = "";

/** An app's page said what it shows (cut to size here as on the server). */
export function setAppView(app: string, view: unknown) {
  if (!/^[\w-]{1,40}$/.test(app)) return;
  const v = cleanView(view);
  if (v) views[app] = v;
  else delete views[app];
}
/** Which app the person is looking at ("" for anything that isn't an app's page: a chat, a project, Search). */
export function setFrontApp(app: string) {
  front = app;
}
/** Where the person is (App.tsx, as the view changes). */
export function setWhere(w: Where | null) {
  where = w;
}
/** A chat takes the person somewhere (go_to): where they were is kept, for "go back". */
export function leaving() {
  const w = whereNow();
  if (w) back = w;
}
/** What a project's page has in front (null: no project's page is shown). */
export function setProjectFront(p: typeof inProject) {
  inProject = p;
}
/** Settings is open at this page ("": closed); the terminal drawer is open. */
export function setOverlays(o: { settings?: string; terminal?: boolean }) {
  if (o.settings !== undefined) settings = o.settings;
  if (o.terminal !== undefined) terminal = o.terminal;
}

/** The words in Search's field (SearchView.tsx). */
export function setSearchWords(q: string) {
  searchWords = q.trim().slice(0, 200);
}

/** Where the person is now, with what's in front in a project and what's open over it. */
function whereNow(): Where | null {
  if (!where) return null;
  const w: Where = { ...where };
  const p = inProject;
  if (w.kind === "project" && p && p.id === w.id) {
    if (p.chat) w.chat = p.chat;
    if (p.file) w.file = p.file;
  }
  if (w.kind === "search" && searchWords) w.query = searchWords;
  if (settings) w.settings = settings;
  if (terminal) w.terminal = true;
  return w;
}
/** What a turn or a button's call is sent with. */
export const screenNow = () => {
  const w = whereNow();
  return { front, views: { ...views }, ...(w ? { where: w } : {}), ...(back ? { back } : {}) };
};
