// The code at the left of the peek: its file's text, the places in it marked, the chosen one in the middle (code.ts
// makes the editor). It's only looked at: a press keeps the keyboard in the box, a double click on a line goes there.
import { useEffect, useRef } from "react";
import { StateEffect, type Range } from "@codemirror/state";
import { Decoration, EditorView } from "@codemirror/view";
import { useTranslation } from "react-i18next";
import type { Model } from "./model";
import type { Chosen, Place } from "./types";
import { HIT, HIT_ON, LINE_ON, centre, codeState, langFor, offset, setMarks } from "./code";

export function PeekCode({
  m,
  chosen,
  shownPlace,
  phase,
  box,
}: {
  m: Model;
  chosen: Chosen | null;
  shownPlace: Place | null;
  phase: Model["phase"];
  box: React.RefObject<HTMLDivElement | null>;
}) {
  const { t } = useTranslation("codeTools");
  const code = useRef<HTMLDivElement>(null);
  const pv = useRef<{ view: EditorView; g: Place["group"] } | null>(null);

  // The code: its file's text, the places in it marked, the chosen one in the middle.
  useEffect(() => {
    if (!shownPlace || !code.current) return;
    const g = shownPlace.group;
    // (A file that couldn't be read has a sentence instead.)
    if (g.text == null) {
      pv.current?.view.destroy();
      pv.current = null;
      return;
    }
    if (!pv.current || pv.current.g !== g) {
      if (pv.current) pv.current.view.setState(codeState(g));
      else pv.current = { view: new EditorView({ parent: code.current, state: codeState(g) }), g };
      pv.current.g = g;
      const view = pv.current.view;
      void langFor(g.path).then((lang) => {
        if (lang && pv.current?.view === view && pv.current.g === g)
          view.dispatch({ effects: StateEffect.appendConfig.of(lang) });
      });
    }
    const view = pv.current.view,
      doc = view.state.doc,
      marks: Range<Decoration>[] = [];
    for (const p of g.places) {
      const from = offset(doc, p.from),
        to = Math.max(from, offset(doc, p.to));
      if (p === shownPlace) marks.push(LINE_ON.range(doc.lineAt(from).from));
      if (to > from) marks.push((p === shownPlace ? HIT_ON : HIT).range(from, to));
    }
    view.dispatch({ effects: setMarks.of(Decoration.set(marks, true)) });
    centre(view, offset(doc, shownPlace.from));
  }, [shownPlace, phase]);
  useEffect(
    () => () => {
      pv.current?.view.destroy();
      pv.current = null;
    },
    [],
  );

  // The code is only looked at: a press keeps the keyboard in the box, and a double click on a line goes there. Its
  // scroll bars, and anywhere that isn't the text or its line numbers, do nothing of the sort.
  const onLines = (e: React.MouseEvent) => {
    const view = pv.current?.view,
      el = e.target as Element | null;
    if (!view || !el) return false;
    const r = view.scrollDOM.getBoundingClientRect();
    if (e.clientX - r.left >= view.scrollDOM.clientWidth || e.clientY - r.top >= view.scrollDOM.clientHeight)
      return false;
    return view.contentDOM.contains(el) || !!el.closest?.(".cm-gutters");
  };
  const codeDown = (e: React.MouseEvent) => {
    if (!onLines(e)) return;
    e.preventDefault();
    box.current?.focus({ preventScroll: true });
  };
  const codeDouble = (e: React.MouseEvent) => {
    if (e.button !== 0 || !onLines(e) || !pv.current || !chosen || pv.current.g.text == null) return;
    const view = pv.current.view,
      pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
    if (pos == null) return;
    const line = view.state.doc.lineAt(pos);
    m.go(chosen, { line: line.number - 1, character: pos - line.from });
  };

  const g = shownPlace?.group;
  return (
    <div
      className="cs-pk-code"
      ref={code}
      onMouseDown={codeDown}
      onDoubleClick={codeDouble}
      title={g?.text == null ? undefined : t("peek.codeTip")}
    >
      {g?.text == null && <div className="cs-pk-note">{t("peek.unreadable", { file: g?.name })}</div>}
    </div>
  );
}
