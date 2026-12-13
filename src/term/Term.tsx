// One terminal tab: an xterm on the page, the session's output over its WebSocket (server/term.ts). The session runs
// on the server, so this can lose its connection (a reload, a restart of the server) and say so: what comes back is
// replayed from the server's kept output; what's gone for good offers to start again.
import { useEffect, useRef, useState } from "react";
import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { LoaderCircle, RotateCw, TriangleAlert } from "lucide-react";
import type { Terminal as XTerm, ITheme } from "@xterm/xterm";
import type { FitAddon } from "@xterm/addon-fit";
import type { TermEvent, TermInfo } from "../../shared/term";
import { api } from "../api";

/** What a tab is (a session, as the page keeps it). */
export interface Tab extends Omit<TermInfo, "alive" | "cols" | "rows" | "startedAt"> {}

interface Props {
  tab: Tab; active: boolean; /** Start this terminal afresh (after it's gone, or its shell ended). */ onRestart: (tab: Tab) => void;
  /** Whether a password is kept for this tab's saved terminal: Enter at a password question types it (server/term.ts). */ canAuth?: boolean;
  /** Something the server has to say (a password that couldn't be typed); shown beside the tabs. */ onNote?: (text: string) => void;
}

/** Whether the terminal is waiting at a password question — ssh's "user@host's password:", the passphrase of its
 *  key ("Enter passphrase for key '…':"), or sudo's "[sudo] password for …:". (A long question wraps: the words
 *  on the line above, the colon on this one.) */
const atPassword = (t: XTerm) => {
  const b = t.buffer.active;
  const line = (b.getLine(b.baseY + b.cursorY)?.translateToString(true) ?? "").trimEnd();
  const asked = (s: string) => /password|passphrase/i.test(s);
  return /:\s*["']?$/.test(line) && (asked(line) || asked(b.getLine(b.baseY + b.cursorY - 1)?.translateToString(true) ?? ""));
};

/** The look from the theme's variables, so the terminal follows the theme (and its size follows the settings). The
 *  solid variables, not --panel: xterm can't parse the color-mix a wallpaper makes the surface, and a terminal wants
 *  a whole background under its text whatever the picture behind the portal is doing. */
function themeFromVars(): ITheme {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, or: string) => css.getPropertyValue(name).trim() || or;
  const panel = v("--panel-solid", "") || v("--panel", "#1e1e23");
  return {
    background: panel, foreground: v("--ink", "#e8e6e1"), cursor: v("--accent", "#7aa2f7"),
    cursorAccent: panel, selectionBackground: v("--accent-soft", "#3a4356"),
  };
}
const fontPx = () => parseFloat(getComputedStyle(document.body).fontSize) || 13;

export function Term({ tab, active, onRestart, canAuth, onNote }: Props) {
  const { t: tr } = useTranslation("projects");
  const holder = useRef<HTMLDivElement>(null);
  const term = useRef<XTerm | null>(null), fit = useRef<FitAddon | null>(null);
  const ws = useRef<WebSocket | null>(null);
  const size = useRef({ cols: 0, rows: 0 });
  const [net, setNet] = useState<"wait" | "on" | "retry" | "gone" | "end">("wait");
  // (Read from inside the terminal's own handlers, which are set up once per session.)
  const canAuthRef = useRef(canAuth); canAuthRef.current = canAuth;
  const onNoteRef = useRef(onNote); onNoteRef.current = onNote;

  useEffect(() => {
    let stopped = false, attempt = 0;
    const el = holder.current!;
    let ro: ResizeObserver | null = null, mo: MutationObserver | null = null, themeTimer = 0;
    const enc = new TextEncoder();

    const sendResize = (force = false) => {
      const t = term.current, f = fit.current;
      if (!t || !f || !el.clientWidth || !el.clientHeight) return;
      f.fit();
      if (force || t.cols !== size.current.cols || t.rows !== size.current.rows) {
        size.current = { cols: t.cols, rows: t.rows };
        if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify({ t: "resize", cols: t.cols, rows: t.rows }));
      }
    };

    (async () => {
      const [{ Terminal }, { FitAddon }] = await Promise.all([import("@xterm/xterm"), import("@xterm/addon-fit")]);
      await import("@xterm/xterm/css/xterm.css");
      if (stopped) return;
      const t = new Terminal({
        theme: themeFromVars(), fontSize: fontPx(), fontFamily: "ui-monospace, Consolas, monospace",
        cursorBlink: true, scrollback: 4000,
      });
      const f = new FitAddon();
      t.loadAddon(f);
      term.current = t; fit.current = f;
      t.open(el);
      f.fit();
      size.current = { cols: t.cols, rows: t.rows };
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
        themeTimer = window.setTimeout(() => { if (!stopped && term.current) { term.current.options.theme = themeFromVars(); term.current.options.fontSize = fontPx(); sendResize(true); } }, 150);
      });
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "data-scheme"] });
      ro = new ResizeObserver(() => sendResize());
      ro.observe(el);
      sendResize(true);
      t.focus();

      const connect = () => {
        if (stopped) return;
        const socket = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/term/ws?id=${tab.id}`);
        socket.binaryType = "arraybuffer";
        ws.current = socket;
        socket.onopen = () => { attempt = 0; setNet("on"); sendResize(true); };
        socket.onmessage = (e) => {
          if (typeof e.data === "string") {
            let m: TermEvent;
            try { m = JSON.parse(e.data); } catch { return; }
            if (m.t === "hello") { if (!m.alive) setNet("end"); }
            else if (m.t === "exit") { t.write(`\r\n\x1b[90m${m.code ? i18n.t("projects:term.endedCode", { code: m.code }) : i18n.t("projects:term.ended")}\x1b[0m\r\n`); setNet("end"); }
            else if (m.t === "gone") setNet("gone");
            else if (m.t === "note") onNoteRef.current?.(m.text);
          } else t.write(new Uint8Array(e.data));
        };
        socket.onclose = () => {
          ws.current = null;
          if (stopped) return;
          setNet("retry");
          // (The session may still be there — a reload, a dropped connection — or gone for good: the server
          // restarted. Looked for, then tried again with a longer wait each time.)
          api<{ sessions: TermInfo[] }>("/api/term").then(({ sessions }) => {
            if (stopped) return;
            if (!sessions.some((s) => s.id === tab.id)) return setNet("gone");
            setTimeout(() => { if (!stopped) connect(); }, Math.min(5000, 400 * 2 ** attempt++));
          }).catch(() => { if (!stopped) setTimeout(() => connect(), 2000); });
        };
      };
      connect();
    })();

    return () => {
      stopped = true;
      clearTimeout(themeTimer);
      ro?.disconnect(); mo?.disconnect();
      ws.current?.close();
      term.current?.dispose();
      term.current = null; fit.current = null;
    };
  }, [tab.id]);

  // Brought to the front: fitted and focused (a folded drawer's tabs are hidden, and hidden things don't fit).
  useEffect(() => {
    if (!active) return;
    requestAnimationFrame(() => { const t = term.current; if (!t) return; fit.current?.fit(); t.focus(); });
  }, [active]);

  return (
    <div className="term-pane">
      <div className="term-holder" ref={holder} />
      {(net === "wait" || net === "retry") && <span className={`term-net${net === "retry" ? " retry" : ""}`}>{net === "wait" ? <LoaderCircle className="spin" /> : <LoaderCircle className="spin" />} {net === "wait" ? tr("term.connecting") : tr("term.reconnecting")}</span>}
      {net === "end" && <span className="term-net end">{tr("term.exited")}</span>}
      {net === "gone" && (
        <div className="term-gone">
          <TriangleAlert /> <span>{tr("term.gone")}</span>
          <button className="btn" onClick={() => onRestart(tab)}><RotateCw /> {tr("term.restart")}</button>
        </div>
      )}
    </div>
  );
}