// One terminal tab: an xterm on the page, the session's output over its WebSocket (server/term.ts). The session runs
// on the server, so this can lose its connection (a reload, a restart of the server) and say so: what comes back is
// replayed from the server's kept output; what's gone for good offers to start again.
//
// Keys and the mouse as VS Code has them: Ctrl+C copies when there's a selection (else it's the shell's Ctrl+C),
// Ctrl+Shift+C too; Ctrl+V and Ctrl+Shift+V paste (the browser's own paste, so SSH and every shell get it); a right-click
// copies the selection, or pastes when there's none; Ctrl+F finds in what the terminal shows; Ctrl+click opens a link;
// Ctrl+wheel makes the text bigger or smaller (every terminal, kept). Ctrl+Shift+5 splits.
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { ArrowDown, ArrowUp, CaseSensitive, LoaderCircle, RotateCw, Search, TriangleAlert, X } from "lucide-react";
import type { Terminal as XTerm, ITheme, ILink } from "@xterm/xterm";
import type { FitAddon } from "@xterm/addon-fit";
import type { TermEvent, TermInfo } from "../../shared/term";
import { api } from "../api";

/** What a tab is (a session, as the page keeps it). */
export interface Tab extends Omit<TermInfo, "alive" | "cols" | "rows" | "startedAt"> {}

/** What the drawer can do to a terminal (its tab's menu). */
export interface TermHandle {
  clear(): void;
  find(): void;
  focus(): void;
  copyAll(): Promise<void>;
}

interface Props {
  tab: Tab;
  active: boolean;
  /** Start this terminal afresh (after it's gone, or its shell ended). */ onRestart: (tab: Tab) => void;
  /** Whether a password is kept for this tab's saved terminal: Enter at a password question types it (server/term.ts). */ canAuth?: boolean;
  /** Something the server has to say (a password that couldn't be typed); shown beside the tabs. */ onNote?: (
    text: string,
  ) => void;
  /** Clicked into or focused (the drawer's split: which side is in front). */ onFocus?: () => void;
  /** Ctrl+Shift+5: split, a new terminal beside this one. */ onSplit?: () => void;
}

/** Whether the terminal is waiting at a password question — ssh's "user@host's password:", the passphrase of its
 *  key ("Enter passphrase for key '…':"), or sudo's "[sudo] password for …:". (A long question wraps: the words
 *  on the line above, the colon on this one.) */
const atPassword = (t: XTerm) => {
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
function themeFromVars(): ITheme {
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
const ZOOM_KEY = "term-zoom",
  ZOOM_EVENT = "term-zoom";
const zoom = () => {
  const n = Number(localStorage.getItem(ZOOM_KEY));
  return Number.isFinite(n) ? Math.max(-6, Math.min(16, n)) : 0;
};
const fontPx = () => (parseFloat(getComputedStyle(document.body).fontSize) || 13) + zoom();

/** Web addresses in a line of the terminal, for Ctrl+click. */
const URL_RE = /\bhttps?:\/\/[^\s"'<>`]+[^\s"'<>`.,;:!?)\]}]/g;

/** What was found by Ctrl+F: where each match is (buffer row, column, length). */
interface Hit {
  row: number;
  col: number;
  len: number;
}

export const Term = forwardRef<TermHandle, Props>(function Term(
  { tab, active, onRestart, canAuth, onNote, onFocus, onSplit },
  ref,
) {
  const { t: tr } = useTranslation("projects");
  const holder = useRef<HTMLDivElement>(null);
  const term = useRef<XTerm | null>(null),
    fit = useRef<FitAddon | null>(null);
  const ws = useRef<WebSocket | null>(null);
  const size = useRef({ cols: 0, rows: 0 });
  const [net, setNet] = useState<"wait" | "on" | "retry" | "gone" | "end">("wait");
  const [hint, setHint] = useState<{ x: number; y: number } | null>(null);
  // Find (Ctrl+F): what's looked for, whether case counts, the matches and which one is shown.
  const [finding, setFinding] = useState(false);
  const [q, setQ] = useState(""),
    [caseOn, setCaseOn] = useState(false);
  const [hits, setHits] = useState<Hit[]>([]),
    [at, setAt] = useState(-1);
  const findBox = useRef<HTMLInputElement>(null);
  // (Read from inside the terminal's own handlers, which are set up once per session.)
  const canAuthRef = useRef(canAuth);
  canAuthRef.current = canAuth;
  const onNoteRef = useRef(onNote);
  onNoteRef.current = onNote;
  const onSplitRef = useRef(onSplit);
  onSplitRef.current = onSplit;
  const openFind = useRef(() => {});
  openFind.current = () => {
    const sel = term.current?.getSelection() || "";
    if (sel && !sel.includes("\n")) setQ(sel);
    setFinding(true);
    requestAnimationFrame(() => {
      findBox.current?.focus();
      findBox.current?.select();
    });
  };

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      onNoteRef.current?.(tr("term.copyFailed"));
    }
  };
  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) term.current?.paste(text);
    } catch {
      onNoteRef.current?.(tr("term.pasteFailed"));
    }
  };

  useImperativeHandle(
    ref,
    () => ({
      clear: () => {
        term.current?.clear();
        term.current?.focus();
      },
      find: () => openFind.current(),
      focus: () => term.current?.focus(),
      copyAll: async () => {
        const t = term.current;
        if (!t) return;
        t.selectAll();
        const all = t.getSelection().replace(/\s+$/, "");
        t.clearSelection();
        await copy(all);
      },
    }),
    [],
  );

  useEffect(() => {
    let stopped = false,
      attempt = 0;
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
        void copy(t.getSelection());
        t.clearSelection();
      } else void paste();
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

      // The keys the page takes before the shell: copy, paste, find, split. Everything else is the shell's.
      t.attachCustomKeyEventHandler((e) => {
        if (e.type !== "keydown") return true;
        const ctrl = e.ctrlKey && !e.altKey && !e.metaKey,
          k = e.key.toLowerCase();
        if (ctrl && k === "c" && (e.shiftKey || t.hasSelection())) {
          e.preventDefault();
          if (t.hasSelection()) {
            void copy(t.getSelection());
            if (!e.shiftKey) t.clearSelection();
          }
          return false;
        }
        // (Left to the browser, whose paste the terminal takes as pasted text: in a shell over SSH too.)
        if (ctrl && k === "v") return false;
        if (ctrl && !e.shiftKey && k === "f") {
          e.preventDefault();
          openFind.current();
          return false;
        }
        if (ctrl && e.shiftKey && (e.code === "Digit5" || k === "%")) {
          e.preventDefault();
          onSplitRef.current?.();
          return false;
        }
        return true;
      });

      // Links: Ctrl+click opens a web address in the browser; hovering says so.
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
                if (ev.ctrlKey || ev.metaKey) window.open(url, "_blank", "noopener,noreferrer");
              },
              hover: (ev) => {
                const r = el.getBoundingClientRect();
                setHint({ x: ev.clientX - r.left, y: ev.clientY - r.top });
              },
              leave: () => setHint(null),
            });
          }
          done(links.length ? links : undefined);
        },
      });

      t.onData((d) => {
        // Enter at a password question asks the server to type the kept password (server/term.ts) — when this tab's
        // saved terminal has one. Anywhere else, Enter goes to the terminal as it always did.
        if (d === "\r" && canAuthRef.current && atPassword(t)) {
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

      const connect = () => {
        if (stopped) return;
        const socket = new WebSocket(
          `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/term/ws?id=${tab.id}`,
        );
        socket.binaryType = "arraybuffer";
        ws.current = socket;
        socket.onopen = () => {
          attempt = 0;
          setNet("on");
          sendResize(true);
        };
        socket.onmessage = (e) => {
          if (typeof e.data === "string") {
            let m: TermEvent;
            try {
              m = JSON.parse(e.data);
            } catch {
              return;
            }
            if (m.t === "hello") {
              if (!m.alive) setNet("end");
            } else if (m.t === "exit") {
              t.write(
                `\r\n\x1b[90m${m.code ? i18n.t("projects:term.endedCode", { code: m.code }) : i18n.t("projects:term.ended")}\x1b[0m\r\n`,
              );
              setNet("end");
            } else if (m.t === "gone") setNet("gone");
            else if (m.t === "note") onNoteRef.current?.(m.text);
          } else t.write(new Uint8Array(e.data));
        };
        socket.onclose = () => {
          ws.current = null;
          if (stopped) return;
          setNet("retry");
          // (The session may still be there — a reload, a dropped connection — or gone for good: the server
          // restarted. Looked for, then tried again with a longer wait each time.)
          api<{ sessions: TermInfo[] }>("/api/term")
            .then(({ sessions }) => {
              if (stopped) return;
              if (!sessions.some((s) => s.id === tab.id)) return setNet("gone");
              setTimeout(
                () => {
                  if (!stopped) connect();
                },
                Math.min(5000, 400 * 2 ** attempt++),
              );
            })
            .catch(() => {
              if (!stopped) setTimeout(() => connect(), 2000);
            });
        };
      };
      connect();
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
    };
  }, [tab.id]);

  // Brought to the front: fitted and focused (a folded drawer's tabs are hidden, and hidden things don't fit).
  useEffect(() => {
    if (!active) return;
    requestAnimationFrame(() => {
      const t = term.current;
      if (!t) return;
      fit.current?.fit();
      t.focus();
    });
  }, [active]);

  // Find: every match in what the terminal keeps (its scrollback too), the one nearest the bottom shown first.
  const search = (text: string, sensitive: boolean, from?: number) => {
    const t = term.current;
    if (!t || !text) {
      setHits([]);
      setAt(-1);
      t?.clearSelection();
      return;
    }
    const b = t.buffer.active,
      found: Hit[] = [],
      want = sensitive ? text : text.toLowerCase();
    for (let row = 0; row < b.length; row++) {
      const raw = b.getLine(row)?.translateToString(true) ?? "",
        line = sensitive ? raw : raw.toLowerCase();
      for (let i = line.indexOf(want); i >= 0; i = line.indexOf(want, i + 1))
        found.push({ row, col: i, len: want.length });
    }
    setHits(found);
    const pick = found.length ? (from !== undefined ? Math.min(from, found.length - 1) : found.length - 1) : -1;
    show(found, pick);
  };
  const show = (list: Hit[], i: number) => {
    setAt(i);
    const t = term.current;
    if (!t) return;
    if (i < 0) {
      t.clearSelection();
      return;
    }
    const h = list[i];
    t.select(h.col, h.row, h.len);
    const top = t.buffer.active.viewportY;
    if (h.row < top || h.row >= top + t.rows) t.scrollToLine(Math.max(0, h.row - Math.floor(t.rows / 2)));
  };
  const step = (by: number) => {
    if (hits.length) show(hits, (at + by + hits.length) % hits.length);
  };
  const endFind = () => {
    setFinding(false);
    term.current?.clearSelection();
    term.current?.focus();
  };

  return (
    <div className="term-pane" onFocusCapture={onFocus} onMouseDown={onFocus}>
      <div className="term-holder" ref={holder} />
      {hint && (
        <span className="term-hint" style={{ left: hint.x + 12, top: hint.y + 14 }}>
          {tr("term.followLink")}
        </span>
      )}
      {finding && (
        <div className="term-find" role="search" onMouseDown={(e) => e.stopPropagation()}>
          <Search />
          <input
            ref={findBox}
            value={q}
            placeholder={tr("term.findPlaceholder")}
            aria-label={tr("term.findPlaceholder")}
            spellCheck={false}
            onChange={(e) => {
              setQ(e.target.value);
              search(e.target.value, caseOn);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (!hits.length) search(q, caseOn);
                else step(e.shiftKey ? 1 : -1);
              } else if (e.key === "Escape") {
                e.preventDefault();
                endFind();
              } else if (e.key.toLowerCase() === "f" && e.ctrlKey) {
                e.preventDefault();
                findBox.current?.select();
              }
            }}
          />
          <span className="term-find-n">
            {q
              ? hits.length
                ? tr("term.findCount", { n: hits.length - at, of: hits.length })
                : tr("term.findNone")
              : ""}
          </span>
          <button
            type="button"
            className={`icon-btn${caseOn ? " on" : ""}`}
            title={tr("term.findCase")}
            aria-pressed={caseOn}
            onClick={() => {
              const c = !caseOn;
              setCaseOn(c);
              search(q, c);
              findBox.current?.focus();
            }}
          >
            <CaseSensitive />
          </button>
          <button
            type="button"
            className="icon-btn"
            title={tr("term.findPrev")}
            disabled={!hits.length}
            onClick={() => step(-1)}
          >
            <ArrowUp />
          </button>
          <button
            type="button"
            className="icon-btn"
            title={tr("term.findNext")}
            disabled={!hits.length}
            onClick={() => step(1)}
          >
            <ArrowDown />
          </button>
          <button type="button" className="icon-btn" title={tr("term.findClose")} onClick={endFind}>
            <X />
          </button>
        </div>
      )}
      {(net === "wait" || net === "retry") && (
        <span className={`term-net${net === "retry" ? " retry" : ""}`}>
          <LoaderCircle className="spin" /> {net === "wait" ? tr("term.connecting") : tr("term.reconnecting")}
        </span>
      )}
      {net === "end" && <span className="term-net end">{tr("term.exited")}</span>}
      {net === "gone" && (
        <div className="term-gone">
          <TriangleAlert /> <span>{tr("term.gone")}</span>
          <button className="btn" onClick={() => onRestart(tab)}>
            <RotateCw /> {tr("term.restart")}
          </button>
        </div>
      )}
    </div>
  );
});
