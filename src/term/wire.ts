// What a terminal takes before its shell (Term.tsx): the keys the page handles (copy, paste, find, split) and web
// addresses to Ctrl+click.
import type { Terminal as XTerm, ILink } from "@xterm/xterm";
import { openSiteHere } from "../code/sites";
import { URL_RE } from "./look";

/** What the terminal's own handlers call (read when they're used, so they're always the latest). */
export interface Live {
  /** Whether a password is kept for this tab's saved terminal. */ canAuth?: boolean;
  onNote?: (text: string) => void;
  onSplit?: () => void;
  openFind: () => void;
  copy: (text: string) => Promise<void>;
  paste: () => Promise<void>;
}

/** The keys the page takes before the shell: copy, paste, find, split. Everything else is the shell's. */
export function wireKeys(t: XTerm, live: { current: Live }) {
  t.attachCustomKeyEventHandler((e) => {
    if (e.type !== "keydown") return true;
    const ctrl = e.ctrlKey && !e.altKey && !e.metaKey,
      k = e.key.toLowerCase();
    if (ctrl && k === "c" && (e.shiftKey || t.hasSelection())) {
      e.preventDefault();
      if (t.hasSelection()) {
        void live.current.copy(t.getSelection());
        if (!e.shiftKey) t.clearSelection();
      }
      return false;
    }
    // (Left to the browser, whose paste the terminal takes as pasted text: in a shell over SSH too.)
    if (ctrl && k === "v") return false;
    if (ctrl && !e.shiftKey && k === "f") {
      e.preventDefault();
      live.current.openFind();
      return false;
    }
    if (ctrl && e.shiftKey && (e.code === "Digit5" || k === "%")) {
      e.preventDefault();
      live.current.onSplit?.();
      return false;
    }
    return true;
  });
}

/** Links: Ctrl+click opens a web address in the browser (a dev server's on this computer: in a browser tab of the
 *  project in front); hovering says so (`hint`: where the pointer is, or null). */
export function wireLinks(t: XTerm, el: HTMLElement, hint: (at: { x: number; y: number } | null) => void) {
  t.registerLinkProvider({
    provideLinks: (y, done) => {
      const line = t.buffer.active.getLine(y - 1)?.translateToString(true) ?? "";
      const links: ILink[] = [];
      for (const m of line.matchAll(URL_RE)) {
        const x = (m.index ?? 0) + 1;
        links.push({
          text: m[0],
          range: { start: { x, y }, end: { x: x + m[0].length - 1, y } },
          decorations: { underline: true, pointerCursor: true },
          activate: (ev, url) => {
            if ((ev.ctrlKey || ev.metaKey) && !openSiteHere(url)) window.open(url, "_blank", "noopener,noreferrer");
          },
          hover: (ev) => {
            const r = el.getBoundingClientRect();
            hint({ x: ev.clientX - r.left, y: ev.clientY - r.top });
          },
          leave: () => hint(null),
        });
      }
      done(links.length ? links : undefined);
    },
  });
}
