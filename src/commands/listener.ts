// The one keydown listener on the window, ahead of everything else on the page: it turns keys into commands, and
// waits for the second key of a two-key shortcut.
import { comboOf } from "./keys";
import { bindings } from "./custom";
import { editorAt, run } from "./handlers";
import type { CommandDef } from "./types";

// ---- The listener ----
/** The first key of a two-key shortcut was pressed: the second is waited for (and said in the status line). */
let pending: { keys: string; timer: number } | null = null;
let pendingNote: ((keys: string | null) => void) | null = null;
export function onPending(f: (keys: string | null) => void) {
  pendingNote = f;
}
/** While a shortcut is being recorded (Settings), keys aren't commands. */
let recording = false;
export function setRecording(on: boolean) {
  recording = on;
}
const FREE = /^(F\d{1,2}|Escape)$/;
function clearPending() {
  if (pending) {
    clearTimeout(pending.timer);
    pending = null;
    pendingNote?.(null);
  }
}
addEventListener(
  "keydown",
  (e) => {
    if (recording || e.isComposing) return;
    // (AltGr is Ctrl+Alt to the browser: it types characters, which are never shortcuts.)
    if (e.getModifierState?.("AltGraph")) return;
    const combo = comboOf(e);
    if (!combo) return;
    const keys = pending ? `${pending.keys} ${combo}` : combo;
    // (The editor's commands are for its text; in its find field, say, the keys are the field's.)
    // (A box in the text with keys of its own, as the question box of code/ext/inlineAsk.tsx, isn't the text.)
    const target = e.target as HTMLElement,
      near = editorAt(target),
      view = near && near.contentDOM.contains(target) && !target.closest?.("[data-own-keys]") ? near : null;
    const inTerm = !!target.closest?.(".xterm"),
      inField = !view && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable);
    // (A key without Ctrl, Alt or Meta types something in a field or the text: it's a shortcut only outside them.)
    const plain = !e.ctrlKey && !e.altKey && !e.metaKey && !FREE.test(combo.split("+").pop()!);
    const fits = (c: CommandDef) => {
      if (inTerm && !c.terminal) return false;
      if (c.when === "editor") return !!view;
      return !(plain && (inField || view));
    };
    const table = bindings(),
      list = (table.get(keys) || []).filter(fits);
    for (const c of list) {
      if (run(c.id, c.when === "editor" ? view : null)) {
        e.preventDefault();
        e.stopPropagation();
        clearPending();
        return;
      }
    }
    if (!pending && !inTerm && [...table.keys()].some((k) => k.startsWith(`${keys} `))) {
      e.preventDefault();
      e.stopPropagation();
      pending = { keys, timer: window.setTimeout(clearPending, 3000) };
      pendingNote?.(keys);
      return;
    }
    if (pending) {
      e.preventDefault();
      e.stopPropagation();
      clearPending();
    }
  },
  true,
);
