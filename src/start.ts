// What Archmarshal shows when it opens, and what it keeps of where the person is.
//
// Three things decide, the first that has something winning:
//   1. The address: "#chat/<id>", "#project/<id>", "#app/<id>", "#mail", "#drive", "#search" (a link someone opened, or the
//      address this tab had). It is kept in step with the place as the person moves (replaceState: no history entries).
//   2. This tab's own memory (sessionStorage): what it showed last. Only a reload (or a duplicated or restored tab) has
//      it; a new tab or window starts without. So F5 stays where it was, also on a new chat, which has no address.
//   3. Settings → Start page (the server's settings, shared/types/ StartSettings): a new chat, where I left off
//      (this browser's memory, localStorage), a project, or an app.
import i18n from "i18next";
import type { StartSettings } from "../shared/types";
import type { View } from "./App";
import { aiOn, aiPlace } from "./side";

const TAB = "portal-tab-place",
  LAST = "portal-last-place";
/** Where the place comes from: it decides what's said when it's gone. */
export type From = "address" | "tab" | "setting" | "last";
export interface Opening {
  view: View;
  from: From;
}

const ID = /^[\w.:%/-]{1,300}$/;
function valid(v: unknown): View | null {
  const x = v as Partial<{ kind: string; id: unknown }> | null;
  if (!x || typeof x !== "object") return null;
  if (x.kind === "chat") return { kind: "chat", id: typeof x.id === "string" && ID.test(x.id) ? x.id : null };
  if (x.kind === "search" || x.kind === "mail" || x.kind === "drive") return { kind: x.kind };
  if ((x.kind === "project" || x.kind === "app") && typeof x.id === "string" && ID.test(x.id))
    return { kind: x.kind, id: x.id };
  return null;
}
const read = (store: () => Storage, key: string) => {
  try {
    return valid(JSON.parse(store().getItem(key) || "null"));
  } catch {
    return null;
  }
};
const write = (store: () => Storage, key: string, v: View) => {
  try {
    store().setItem(key, JSON.stringify(v));
  } catch {
    /* storage blocked: nothing kept */
  }
};

/** The place an address names ("" or anything else: none). */
export function placeOf(hash: string): View | null {
  const m = /^#(chat|project|app)\/(.+)$/.exec(hash) || /^#(mail|drive|search)$/.exec(hash);
  if (!m) return null;
  let id = "";
  try {
    id = m[2] ? decodeURIComponent(m[2]) : "";
  } catch {
    return null;
  }
  return valid(m[2] ? { kind: m[1], id } : { kind: m[1] });
}
/** The address of a place (a new chat has none). */
export const hashOf = (v: View) =>
  v.kind === "chat"
    ? v.id
      ? `#chat/${encodeURIComponent(v.id)}`
      : ""
    : v.kind === "project" || v.kind === "app"
      ? `#${v.kind}/${encodeURIComponent(v.id)}`
      : `#${v.kind}`;

/** What shows first, from the address, this tab, or the setting (see the top). Without AI (side.ts) a place that is
 *  only there with it counts as none; the new chat at the end then becomes the start app (App/useHome.ts). */
export function opening(start: StartSettings): Opening {
  const there = (v: View | null) => (v && (aiOn() || !aiPlace(v)) ? v : null);
  const asked = there(placeOf(location.hash));
  if (asked) return { view: asked, from: "address" };
  const tab = there(read(() => sessionStorage, TAB));
  if (tab) return { view: tab, from: "tab" };
  if (start.show === "last") {
    const last = there(read(() => localStorage, LAST));
    if (last) return { view: last, from: "last" };
  }
  if (start.show === "project" && start.project && aiOn())
    return { view: { kind: "project", id: start.project }, from: "setting" };
  if ((start.show === "app" || !aiOn()) && start.app)
    return {
      view: start.app === "mail" || start.app === "drive" ? { kind: start.app } : { kind: "app", id: start.app },
      from: "setting",
    };
  return { view: { kind: "chat", id: null }, from: "setting" };
}

/** A test's chat or project, which "where I left off" never brings back (its title starts with "[TEST]"). */
export const isTest = (title?: string) => !!title && /^\s*\[test\]/i.test(title);

/** The place shown now: this tab keeps it, the address says it, and (unless `passing`: a test, something about to be
 *  gone) it's where this browser left off. */
export function keepPlace(v: View, passing = false) {
  write(() => sessionStorage, TAB, v);
  if (!passing) write(() => localStorage, LAST, v);
  const hash = hashOf(v);
  if (hash !== location.hash) history.replaceState(history.state, "", hash || location.pathname + location.search);
}

/** The line said when a place can't be shown and a new chat opens instead, in the language shown when it's called:
 *  call it where it's shown (in render), not once to keep the words (docs/i18n.md, "Outside React"). One whole sentence
 *  per case, as "the project" and "the app" take different words in other languages. */
export function goneNote(v: View, from: From) {
  // (Whole keys, written out, so scripts/i18n-check.mjs sees each of them used.)
  const keys = {
    project: {
      address: "start.gone.projectAddress",
      tab: "start.gone.projectTab",
      setting: "start.gone.projectSetting",
      last: "start.gone.projectLast",
    },
    chat: {
      address: "start.gone.chatAddress",
      tab: "start.gone.chatTab",
      setting: "start.gone.chatSetting",
      last: "start.gone.chatLast",
    },
    app: {
      address: "start.gone.appAddress",
      tab: "start.gone.appTab",
      setting: "start.gone.appSetting",
      last: "start.gone.appLast",
    },
  } as const;
  return i18n.t(keys[v.kind === "project" ? "project" : v.kind === "chat" ? "chat" : "app"][from], { ns: "settings" });
}
