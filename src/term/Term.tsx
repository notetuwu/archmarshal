// One terminal tab: an xterm on the page, the session's output over its WebSocket (server/term/). The session runs
// on the server, so this can lose its connection (a reload, a restart of the server) and say so: what comes back is
// replayed from the server's kept output; what's gone for good offers to start again.
//
// Keys and the mouse as VS Code has them: Ctrl+C copies when there's a selection (else it's the shell's Ctrl+C),
// Ctrl+Shift+C too; Ctrl+V and Ctrl+Shift+V paste (the browser's own paste, so SSH and every shell get it); a right-click
// copies the selection, or pastes when there's none; Ctrl+F finds in what the terminal shows; Ctrl+click opens a link;
// Ctrl+wheel makes the text bigger or smaller (every terminal, kept). Ctrl+Shift+5 splits.
// The parts: useTermSession.ts (the xterm and its session), useFind.ts with FindBar.tsx, look.ts, wire.ts, connect.ts.
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { useTranslation } from "react-i18next";
import { LoaderCircle, RotateCw, TriangleAlert } from "lucide-react";
import { FindBar } from "./FindBar";
import type { Tab, TermHandle } from "./types";
import { useFind } from "./useFind";
import { useTermSession } from "./useTermSession";
import type { Live } from "./wire";

export type { Tab, TermHandle } from "./types";

interface Props {
  tab: Tab;
  active: boolean;
  /** Start this terminal afresh (after it's gone, or its shell ended). */ onRestart: (tab: Tab) => void;
  /** Whether a password is kept for this tab's saved terminal: Enter at a password question types it (server/term/). */ canAuth?: boolean;
  /** Something the server has to say (a password that couldn't be typed); shown beside the tabs. */ onNote?: (
    text: string,
  ) => void;
  /** Clicked into or focused (the drawer's split: which side is in front). */ onFocus?: () => void;
  /** Ctrl+Shift+5: split, a new terminal beside this one. */ onSplit?: () => void;
}

export const Term = forwardRef<TermHandle, Props>(function Term(
  { tab, active, onRestart, canAuth, onNote, onFocus, onSplit },
  ref,
) {
  const { t: tr } = useTranslation("projects");
  const holder = useRef<HTMLDivElement>(null);
  // (Read from inside the terminal's own handlers, which are set up once per session.)
  const live = useRef<Live>(null!);
  const { term, fit, net, hint } = useTermSession(tab.id, holder, live);
  const find = useFind(term);

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      live.current.onNote?.(tr("term.copyFailed"));
    }
  };
  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) term.current?.paste(text);
    } catch {
      live.current.onNote?.(tr("term.pasteFailed"));
    }
  };
  live.current = { canAuth, onNote, onSplit, openFind: find.openFind, copy, paste };

  useImperativeHandle(
    ref,
    () => ({
      clear: () => {
        term.current?.clear();
        term.current?.focus();
      },
      find: () => live.current.openFind(),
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

  return (
    <div className="term-pane" onFocusCapture={onFocus} onMouseDown={onFocus}>
      <div className="term-holder" ref={holder} />
      {hint && (
        <span className="term-hint" style={{ left: hint.x + 12, top: hint.y + 14 }}>
          {tr("term.followLink")}
        </span>
      )}
      {find.finding && <FindBar f={find} />}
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
