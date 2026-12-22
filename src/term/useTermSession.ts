// A terminal tab's session on the page (Term.tsx): the xterm made (loaded when first wanted), sized to its holder and
// styled from the theme, its keys, links and mouse wired, and its line to the server kept (connect.ts).
import { useEffect, useRef, useState, type RefObject } from "react";
import type { Terminal as XTerm } from "@xterm/xterm";
import type { FitAddon } from "@xterm/addon-fit";
import { connectTerm } from "./connect";
import { fontPx, themeFromVars, ZOOM_EVENT, ZOOM_KEY, zoom, atPassword } from "./look";
import type { Net } from "./types";
import { wireKeys, wireLinks, type Live } from "./wire";

/** (The page and the shells are on the same computer, but for one paired from elsewhere.) */
const WINDOWS = /Windows/.test(navigator.userAgent);

export function useTermSession(id: string, holder: RefObject<HTMLDivElement | null>, live: RefObject<Live>) {
  const term = useRef<XTerm | null>(null),
    fit = useRef<FitAddon | null>(null);
  const ws = useRef<WebSocket | null>(null);
  const size = useRef({ cols: 0, rows: 0 });
  const [net, setNet] = useState<Net>("wait");
  const [hint, setHint] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    let stopped = false;
    const el = holder.current!;
    let ro: ResizeObserver | null = null,
      mo: MutationObserver | null = null,
      themeTimer = 0;
    const enc = new TextEncoder();

    const sendResize = (force = false) => {
      const t = term.current,
        f = fit.current;
      if (!t || !f || !el.clientWidth || !el.clientHeight) return;
      f.fit();
      if (force || t.cols !== size.current.cols || t.rows !== size.current.rows) {
        size.current = { cols: t.cols, rows: t.rows };
        if (ws.current?.readyState === WebSocket.OPEN)
          ws.current.send(JSON.stringify({ t: "resize", cols: t.cols, rows: t.rows }));
      }
    };
    const restyle = () => {
      if (!stopped && term.current) {
        term.current.options.theme = themeFromVars();
        term.current.options.fontSize = fontPx();
        sendResize(true);
      }
    };

    // Ctrl+wheel: bigger or smaller, every terminal (they hear it through the event).
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      e.stopPropagation();
      localStorage.setItem(ZOOM_KEY, String(Math.max(-6, Math.min(16, zoom() + (e.deltaY < 0 ? 1 : -1)))));
      window.dispatchEvent(new Event(ZOOM_EVENT));
    };
    // A right-click copies what's selected, or pastes when nothing is (VS Code's way on Windows).
    const context = (e: MouseEvent) => {
      e.preventDefault();
      const t = term.current;
      if (!t) return;
      if (t.hasSelection()) {
        void live.current.copy(t.getSelection());
        t.clearSelection();
      } else void live.current.paste();
      t.focus();
    };
    el.addEventListener("wheel", wheel, { passive: false, capture: true });
    el.addEventListener("contextmenu", context);
    window.addEventListener(ZOOM_EVENT, restyle);

    (async () => {
      const [{ Terminal }, { FitAddon }] = await Promise.all([import("@xterm/xterm"), import("@xterm/addon-fit")]);
      await import("@xterm/xterm/css/xterm.css");
      if (stopped) return;
      const t = new Terminal({
        theme: themeFromVars(),
        fontSize: fontPx(),
        fontFamily: "ui-monospace, Consolas, monospace",
        cursorBlink: true,
        // (Windows' console keeps its own picture of the screen and draws it anew when resized. xterm has to know, or the
        // cursor and the lines end up in different places.)
        ...(WINDOWS ? { windowsPty: { backend: "conpty" as const, buildNumber: 22000 } } : {}),
        scrollback: 10000,
        // (Alt+click puts the cursor there, as in VS Code; a word is selected with a double-click.)
        altClickMovesCursor: true,
        rightClickSelectsWord: false,
        wordSeparator: " ()[]{}',\"`|;<>",
      });
      const f = new FitAddon();
      t.loadAddon(f);
      term.current = t;
      fit.current = f;
      t.open(el);
      f.fit();
      size.current = { cols: t.cols, rows: t.rows };
      // (xterm's own stylesheet paints the whole holder with the theme's background; left out, the drawer's ground
      // shows through instead, and no band of its own is left under the lines.)
      el.classList.add("term-see");

      wireKeys(t, live);
      wireLinks(t, el, setHint);

      t.onData((d) => {
        // Enter at a password question asks the server to type the kept password (server/term/) — when this tab's
        // saved terminal has one. Anywhere else, Enter goes to the terminal as it always did.
        if (d === "\r" && live.current.canAuth && atPassword(t)) {
          if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify({ t: "auth" }));
          return;
        }
        if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(enc.encode(d));
      });
      // The theme and the size follow the page: re-read when the scheme or the settings change.
      mo = new MutationObserver(() => {
        clearTimeout(themeTimer);
        themeTimer = window.setTimeout(restyle, 150);
      });
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "data-scheme"] });
      ro = new ResizeObserver(() => sendResize());
      ro.observe(el);
      sendResize(true);
      t.focus();

      connectTerm({
        id,
        t,
        ws,
        stopped: () => stopped,
        setNet,
        sendResize,
        note: (text) => live.current.onNote?.(text),
      });
    })();

    return () => {
      stopped = true;
      clearTimeout(themeTimer);
      ro?.disconnect();
      mo?.disconnect();
      el.removeEventListener("wheel", wheel, { capture: true });
      el.removeEventListener("contextmenu", context);
      window.removeEventListener(ZOOM_EVENT, restyle);
      ws.current?.close();
      term.current?.dispose();
      term.current = null;
      fit.current = null;
      el.classList.remove("term-see");
    };
  }, [id]);

  return { term, fit, net, hint };
}
