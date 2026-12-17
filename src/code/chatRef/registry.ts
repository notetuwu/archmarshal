// The code views on the page and the chats, as they told this module (keyed by their elements, not through React):
// which chat a reference goes to, and a version the chats watch for changes.
import type { Ref, SentRef } from "./refs";

/** What a code view says it shows. */
export interface Source {
  el: HTMLElement;
  /** The file in front with its selected lines, or null (none, or not a file of the folder). */
  now: Ref | null;
  /** The file in front is kept from the model (no chip then). */
  kept: boolean;
  /** A file of one of its folders as a reference: or why it can't be one. */
  refOf(root: string, rel: string): Ref | string;
  /** Opens a sent reference's file at its lines; false when it isn't a file of these folders. */
  open(r: SentRef): boolean;
  say(text: string, ok?: boolean): void;
}
export interface Target {
  form: () => HTMLElement | null;
  add: (r: Ref) => void;
}
export const sources = new Map<HTMLElement, Source>();
export const targets = new Set<Target>();
let version = 0;
const listeners = new Set<() => void>();
export function bump() {
  version++;
  for (const l of listeners) l();
}
export const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export const getVersion = () => version;
const visible = (el: HTMLElement | null) =>
  !!el && el.isConnected && (el.checkVisibility ? el.checkVisibility() : el.offsetParent !== null);
/** The code view an element sits in. */
export function sourceOf(el: Element | null): Source | null {
  for (
    let at = el?.closest?.(".cs") as HTMLElement | null;
    at;
    at = at.parentElement?.closest(".cs") as HTMLElement | null
  ) {
    const s = sources.get(at);
    if (s) return s;
  }
  return null;
}
/** The chat a reference goes to: of those in the code view and shown, the one the keyboard is in, else the one in the
 *  tile with the focus (a project's chats), else the first. */
export function targetIn(root: HTMLElement): Target | null {
  const shown = [...targets].filter((t) => {
    const f = t.form();
    return !!f && root.contains(f) && visible(f) && sourceOf(f)?.el === root;
  });
  const at = document.activeElement;
  return (
    shown.find((t) => t.form()!.contains(at)) ||
    shown.find((t) => t.form()!.closest(".pj-tile.focused")) ||
    shown[0] ||
    null
  );
}
