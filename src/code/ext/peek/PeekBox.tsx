// The peek's box, drawn by React in its widget: the head, the code at the left and the places at the right (or a
// sentence while it looks, or when there's nothing), and the grip at the bottom edge for its height.
import { useEffect, useReducer, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { Model } from "./model";
import { kindKeys } from "./kinds";
import { dragHeight } from "./height";
import { peekKeyDown } from "./keys";
import { PeekHead } from "./PeekHead";
import { PeekCode } from "./PeekCode";
import { PeekList } from "./PeekList";

export function PeekBox({ m, dom }: { m: Model; dom: HTMLElement }) {
  const { t } = useTranslation("codeTools");
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => m.sub(redraw), [m]);
  const box = useRef<HTMLDivElement>(null);
  const { chosen, phase } = m;
  const shownPlace = chosen ? chosen.p || chosen.g.places[0] : null;

  // The keyboard comes here when it opens; the box is brought into sight once (not past the line it's under).
  useEffect(() => {
    if (m.focus) {
      m.focus = false;
      box.current?.focus({ preventScroll: true });
    }
    if (m.shown) return;
    m.shown = true;
    const view = m.view;
    view.requestMeasure({
      read: () => ({
        box: dom.getBoundingClientRect(),
        port: view.scrollDOM.getBoundingClientRect(),
        line: view.defaultLineHeight,
      }),
      write: ({ box: b, port, line }) => {
        const below = b.bottom - port.bottom + 8,
          room = b.top - port.top - line * 2;
        if (below > 0 && room > 0) view.scrollDOM.scrollTop += Math.min(below, room);
      },
    });
  }, [m, dom]);

  const rows = phase === "ready" ? m.rows() : [];
  const n = m.places.length,
    k = kindKeys(m.what),
    name = m.word;
  const count = name ? t(k.count, { count: n, name }) : t(k.countAll, { count: n });
  return (
    <div
      className="cs-pk-box"
      ref={box}
      tabIndex={0}
      onKeyDown={(e) => peekKeyDown(e, m, rows, box.current)}
      onMouseDown={(e) => {
        if (e.target === box.current) e.preventDefault();
      }}
      onContextMenu={
        (e) => e.preventDefault() /* (the editor's menu is about the text, and the browser's has nothing for it) */
      }
    >
      <PeekHead m={m} shownPlace={shownPlace} count={count} />
      {phase !== "ready" ? (
        <div className="cs-pk-note">{phase === "wait" ? t("peek.waiting") : m.message}</div>
      ) : (
        <div className="cs-pk-body">
          <PeekCode m={m} chosen={chosen} shownPlace={shownPlace} phase={phase} box={box} />
          <PeekList m={m} rows={rows} chosen={chosen} label={count} box={box} />
        </div>
      )}
      <div
        className="cs-pk-grip"
        title={t("git.resizeTip")}
        onPointerDown={(e) => dragHeight(e, m, dom, box.current)}
      />
    </div>
  );
}
