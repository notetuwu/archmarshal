// Key presses and how shortcuts are written and shown ("Ctrl+Shift+P"), with this keyboard's characters.
import { bump } from "./store";

// ---- Keys: what a key press is called ----
const NAMES: Record<string, string> = {
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  IntlBackslash: "IntlBackslash",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Space: "Space",
  Enter: "Enter",
  NumpadEnter: "Enter",
  Escape: "Escape",
  Tab: "Tab",
  Backspace: "Backspace",
  Delete: "Delete",
  Insert: "Insert",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
};
const MODS = ["Ctrl", "Shift", "Alt", "Meta"];
/** A key press as a shortcut is written ("Ctrl+Shift+P"): by where the key is, so it's the same whatever the
 *  keyboard's layout; null for a modifier on its own. */
export function comboOf(e: KeyboardEvent): string | null {
  const c = e.code;
  const key =
    NAMES[c] ??
    (/^Key[A-Z]$/.test(c)
      ? c.slice(3)
      : /^Digit\d$/.test(c)
        ? c.slice(5)
        : /^F\d{1,2}$/.test(c)
          ? c
          : /^Numpad\d$/.test(c)
            ? `Num${c.slice(6)}`
            : null);
  if (!key) return null;
  return [e.ctrlKey && "Ctrl", e.shiftKey && "Shift", e.altKey && "Alt", e.metaKey && "Meta", key]
    .filter(Boolean)
    .join("+");
}
/** One spelling for a shortcut typed by hand (modifiers in one order, "cmd" as Meta). */
export function normalize(keys: string): string {
  return keys
    .trim()
    .split(/\s+/)
    .map((step) => {
      const parts = step
        .split(/\+(?!$)/)
        .map((p) => p.trim())
        .filter(Boolean);
      const key = parts.pop() || "";
      const mods = new Set(
        parts.map(
          (m) =>
            (
              ({
                control: "Ctrl",
                ctrl: "Ctrl",
                shift: "Shift",
                alt: "Alt",
                option: "Alt",
                meta: "Meta",
                cmd: "Meta",
                win: "Meta",
              }) as Record<string, string>
            )[m.toLowerCase()] || m,
        ),
      );
      return [...MODS.filter((m) => mods.has(m)), key.length === 1 ? key.toUpperCase() : key].join("+");
    })
    .join(" ");
}
/** The key's character on this keyboard (Chromium tells it), so a German keyboard shows "Ctrl+#" where an American
 *  one shows "Ctrl+\". */
let layout: Map<string, string> | null = null;
(navigator as unknown as { keyboard?: { getLayoutMap?: () => Promise<Map<string, string>> } }).keyboard
  ?.getLayoutMap?.()
  .then((m) => {
    layout = m;
    bump();
  })
  .catch(() => {});
const CODE_OF = Object.fromEntries(
  Object.entries(NAMES)
    .filter(([, n]) => n.length === 1)
    .map(([code, n]) => [n, code]),
);
/** How a shortcut is shown: "Ctrl+Shift+P", with this keyboard's characters. */
export function label(keys: string): string {
  return keys
    .split(" ")
    .map((step) =>
      step
        .split(/\+(?!$)/)
        .map((p) => {
          const code = CODE_OF[p] || (/^[A-Z0-9]$/.test(p) ? (/\d/.test(p) ? `Digit${p}` : `Key${p}`) : "");
          const ch = code && layout?.get(code);
          return ch && ch.length === 1 ? ch.toUpperCase() : p;
        })
        .join("+"),
    )
    .join(" ");
}
