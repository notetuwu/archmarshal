// The Source control tab's layout when it has the side bar's tab to itself: the changes, then the history.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { kept } from "../files";
import { commitWanted, onGitPrefs } from "../git-prefs";

/** The tab's layout: the changes, then the history, whose upper edge is dragged (its height is kept) and which folds. */
export function Pane({
  root,
  top,
  history,
}: {
  root: string;
  top: ReactNode;
  history: (o: { open?: boolean; onFold?: () => void }) => ReactNode;
}) {
  const { t } = useTranslation("codeTools");
  const [open, setOpen] = useState(() => kept.get("code-graph-open", true));
  // A commit asked to be shown (a click on a line's blame note): the history unfolds to show it.
  const wantedN = useRef(0);
  useEffect(
    () =>
      onGitPrefs(() => {
        const w = commitWanted();
        if (w && w.n !== wantedN.current && w.root === root && Date.now() - w.at < 1000) {
          wantedN.current = w.n;
          setOpen(true);
          kept.set("code-graph-open", true);
        }
      }),
    [root],
  );
  const [h, setH] = useState(() => kept.get("code-graph-h", 300));
  const box = useRef<HTMLDivElement>(null);
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !open) return;
    e.preventDefault();
    const el = e.currentTarget,
      y0 = e.clientY,
      h0 = h,
      room = (box.current?.clientHeight || 600) - 150;
    let now = h0;
    el.setPointerCapture(e.pointerId);
    el.classList.add("on");
    const move = (ev: PointerEvent) => {
      now = Math.round(Math.max(90, Math.min(Math.max(90, room), h0 - (ev.clientY - y0))));
      setH(now);
    };
    const up = () => {
      el.classList.remove("on");
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      kept.set("code-graph-h", now);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };
  return (
    <div className="gt" ref={box}>
      {top}
      <div className={`gt-hist${open ? " open" : ""}`} style={open ? { height: h } : undefined}>
        <div
          className="gt-grip"
          onPointerDown={drag}
          title={open ? t("git.resizeTip") : undefined}
          onDoubleClick={() => {
            setH(300);
            kept.set("code-graph-h", 300);
          }}
        />
        {history({
          open,
          onFold: () => {
            setOpen(!open);
            kept.set("code-graph-open", !open);
          },
        })}
      </div>
    </div>
  );
}
