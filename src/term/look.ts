// How a terminal looks and reads (Term.tsx): its colours from the theme, the text's size with Ctrl+wheel's zoom, web
// addresses for Ctrl+click, and whether it waits at a password question.
import type { Terminal as XTerm, ITheme } from "@xterm/xterm";

/** Whether the terminal is waiting at a password question — ssh's "user@host's password:", the passphrase of its
 *  key ("Enter passphrase for key '…':"), or sudo's "[sudo] password for …:". (A long question wraps: the words
 *  on the line above, the colon on this one.) */
export const atPassword = (t: XTerm) => {
  const b = t.buffer.active;
  const line = (b.getLine(b.baseY + b.cursorY)?.translateToString(true) ?? "").trimEnd();
  const asked = (s: string) => /password|passphrase/i.test(s);
  return (
    /:\s*["']?$/.test(line) && (asked(line) || asked(b.getLine(b.baseY + b.cursorY - 1)?.translateToString(true) ?? ""))
  );
};

/** The look from the theme's variables, so the terminal follows the theme (and its size follows the settings). The
 *  solid variables, not --panel: xterm can't parse the color-mix a wallpaper makes the surface, and a terminal wants
 *  a whole background under its text whatever the picture behind the portal is doing. */
export function themeFromVars(): ITheme {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, or: string) => css.getPropertyValue(name).trim() || or;
  const panel = v("--panel-solid", "") || v("--panel", "#1e1e23");
  return {
    background: panel,
    foreground: v("--ink", "#e8e6e1"),
    cursor: v("--accent", "#7aa2f7"),
    cursorAccent: panel,
    selectionBackground: v("--accent-soft", "#3a4356"),
  };
}

// The text's size: the page's, plus what Ctrl+wheel added (every terminal alike, kept in the browser).
export const ZOOM_KEY = "term-zoom",
  ZOOM_EVENT = "term-zoom";
export const zoom = () => {
  const n = Number(localStorage.getItem(ZOOM_KEY));
  return Number.isFinite(n) ? Math.max(-6, Math.min(16, n)) : 0;
};
export const fontPx = () => (parseFloat(getComputedStyle(document.body).fontSize) || 13) + zoom();

/** Web addresses in a line of the terminal, for Ctrl+click. */
export const URL_RE = /\bhttps?:\/\/[^\s"'<>`]+[^\s"'<>`.,;:!?)\]}]/g;
