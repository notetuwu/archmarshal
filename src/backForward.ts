// Going back and forward through everywhere the person was, in one order: the places of the frame (a chat, a project
// with the tab that was in front, an app, Mail…) and the jumps in the files (code/navHistory.ts). The mouse's back and
// forward buttons, Alt+Left and Alt+Right and the top bar's arrows go along it.
// Each step is an entry of the browser's own history too, so its back works as well, also over an app's page, which
// this page can't listen to. What a step is stays here, by its number, which the entry has; after a reload only the
// address is left of the older ones, and going to one goes by that (App/useStart.ts).
import { useSyncExternalStore } from "react";
import type { View } from "./App/types";
import { hashOf } from "./start";

/** A place: what's shown, and in a project the key of the tab in front. */
export interface Spot {
  view: View;
  tab?: string;
}
/** A jump in the files: false when there's nothing left to go to (its page is gone), so it's passed over. */
interface Jump {
  back: () => boolean;
  forward: () => boolean;
}
type Step = { from: Spot; to: Spot } | Jump;

const steps = new Map<number, Step>();
/** The entry the person is at; how far forward leads. */
let at = Number(history.state?.trail) || 0,
  top = at;
/** Where the person is, and that place's address. */
let here: Spot | null = null,
  url = "";
/** The place being gone back to: what shows on the way there isn't a new step. */
let going: { to: Spot; until: number } | null = null;
let last: Spot | null = null,
  timer = 0,
  movedAt = 0,
  off = false;
let visit: (s: Spot) => boolean = () => false;
const listeners = new Set<() => void>();
let shown = { back: at > 0, forward: false };
function tell() {
  const now = { back: at > 0, forward: at < top };
  if (now.back === shown.back && now.forward === shown.forward) return;
  shown = now;
  for (const f of [...listeners]) f();
}

const same = (a: Spot, b: Spot) =>
  a.view.kind === b.view.kind &&
  ("id" in a.view ? a.view.id : "") === ("id" in b.view ? b.view.id : "") &&
  a.tab === b.tab;
const urlOf = (s: Spot) => hashOf(s.view) || location.pathname + location.search;

function push(step: Step, to: string) {
  // (The address already says the new place: the entry left gets its own back.)
  history.replaceState({ ...history.state, trail: at }, "", url || location.href);
  steps.set(++at, step);
  for (let n = at + 1; n <= top; n++) steps.delete(n);
  top = at;
  history.pushState({ trail: at }, "", to || location.href);
  tell();
}
/** The place shown now counts as reached. */
function settle() {
  clearTimeout(timer);
  timer = 0;
  const s = last;
  if (!s) return;
  if (going) {
    if (!same(s, going.to) && Date.now() < going.until) {
      timer = window.setTimeout(settle, going.until - Date.now() + 10);
      return;
    }
    // (There, or as near as it gets: a tab that's gone.)
    going = null;
  } else if (here && !same(here, s)) {
    const from = here;
    here = s;
    push({ from, to: s }, urlOf(s));
  }
  here = s;
  url = urlOf(s);
}
/** The place shown changed. (A moment later, as going to a chat of a project shows the project's last one first.) */
export function reached(s: Spot) {
  if (off) return;
  last = s;
  clearTimeout(timer);
  timer = window.setTimeout(settle, 150);
}
/** The cursor jumped in a file. */
export function jumped(j: Jump) {
  if (off || going) return;
  if (timer) settle();
  push(j, url);
}

/** Does one step the other way; false when it leads nowhere any more. */
function take(step: Step, back: boolean): boolean {
  if ("from" in step) {
    const to = back ? step.from : step.to;
    going = { to, until: Date.now() + 2500 };
    here = to;
    url = urlOf(to);
    if (visit(to)) return true;
    going = null;
    return false;
  }
  return back ? step.back() : step.forward();
}
addEventListener("popstate", (e) => {
  const to = Number((e.state as { trail?: number } | null)?.trail);
  if (off || !Number.isInteger(to) || to === at) return;
  if (timer) settle();
  const back = to < at;
  let done = false,
    known = true;
  while (at !== to) {
    const step = steps.get(back ? at : at + 1);
    at += back ? -1 : 1;
    if (step) done = take(step, back);
    else known = false;
  }
  tell();
  // (From before a reload: by its address, or a new chat, which has none.)
  if (!known) {
    here = null;
    if (!location.hash) dispatchEvent(new CustomEvent("archmarshal-go", { detail: { kind: "new-chat" } }));
    return;
  }
  movedAt = Date.now();
  if (!done) (back ? goBack : goForward)();
});
/** The address changed because of a step just taken, not because someone wrote it. */
export const trailMoved = () => Date.now() - movedAt < 400;

export function goBack(): boolean {
  if (timer && !going) settle();
  if (at <= 0) return false;
  history.back();
  return true;
}
export function goForward(): boolean {
  if (at >= top) return false;
  history.forward();
  return true;
}
/** Whether there is a way back and forward (for the arrows). */
export const useTrail = () =>
  useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => shown,
  );
/** What shows a place again (the frame gives it); `phone`: no trail, its pages have their own way back. */
export function setVisit(f: (s: Spot) => boolean, phone: boolean) {
  visit = f;
  off = phone;
}

// The mouse's back and forward buttons (3 and 4), anywhere on the page: taken from the browser, which would leave the
// page at the trail's end. A window that lies over everything (Settings, a question) is answered first.
for (const type of ["mousedown", "mouseup", "auxclick", "click"] as const) {
  addEventListener(
    type,
    (e) => {
      if (e.button !== 3 && e.button !== 4) return;
      e.preventDefault();
      e.stopPropagation();
      if (type === "mouseup" && !off && !document.querySelector("dialog[open]"))
        (e.button === 3 ? goBack : goForward)();
    },
    true,
  );
}
