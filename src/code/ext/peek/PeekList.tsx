// The places at the right of the peek, by file (a file folds): a click chooses one, a double click goes there.
import { useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight } from "lucide-react";
import type { Model } from "./model";
import type { Chosen, Place } from "./types";

export function PeekList({
  m,
  rows,
  chosen,
  label,
  box,
}: {
  m: Model;
  rows: Chosen[];
  chosen: Chosen | null;
  label: string;
  box: React.RefObject<HTMLDivElement | null>;
}) {
  const { t } = useTranslation("codeTools");
  const list = useRef<HTMLDivElement>(null);
  // The chosen row stays in sight in the list (its own scroll only).
  useLayoutEffect(() => {
    const el = list.current,
      row = el?.querySelector<HTMLElement>(".cs-pk-row.on");
    if (!el || !row) return;
    const top = row.getBoundingClientRect().top - el.getBoundingClientRect().top - el.clientTop + el.scrollTop;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + row.offsetHeight > el.scrollTop + el.clientHeight)
      el.scrollTop = top + row.offsetHeight - el.clientHeight;
  });
  return (
    <div className="cs-pk-list" ref={list} role="tree" aria-label={label}>
      {rows.map((r) => {
        const on = r.g === chosen?.g && r.p === chosen?.p;
        if (!r.p)
          return (
            <div
              key={`f:${r.g.path}`}
              role="treeitem"
              aria-expanded={r.g.open}
              aria-selected={on}
              className={`cs-pk-row cs-pk-file${on ? " on" : ""}`}
              title={r.g.path}
              onMouseDown={(e) => {
                e.preventDefault();
                box.current?.focus({ preventScroll: true });
                r.g.open = !r.g.open;
                m.choose({ g: r.g, p: null });
              }}
            >
              <ChevronRight className={`cs-chev${r.g.open ? " open" : ""}`} />
              <b>{r.g.name}</b>
              <span className="cs-pk-dir">{r.g.dir}</span>
              <span className="count">{r.g.places.length}</span>
            </div>
          );
        const p = r.p;
        return (
          <div
            key={`p:${p.path}:${p.from.line}:${p.from.character}:${p.to.line}:${p.to.character}`}
            role="treeitem"
            aria-selected={on}
            className={`cs-pk-row cs-pk-place${on ? " on" : ""}`}
            title={t("peek.placeTip", { line: p.from.line + 1 })}
            onMouseDown={(e) => {
              e.preventDefault();
              box.current?.focus({ preventScroll: true });
              if (e.detail >= 2) m.go(r);
              else m.choose(r);
            }}
          >
            <LineText p={p} />
            <span className="cs-pk-ln">{p.from.line + 1}</span>
          </div>
        );
      })}
    </div>
  );
}

/** A place's line in the list, its name marked (the start cut when the name is far along). */
function LineText({ p }: { p: Place }) {
  const line = p.group.lines?.[p.from.line];
  if (line == null) return <span className="cs-pk-text">(line {p.from.line + 1})</span>;
  const lead = line.length - line.trimStart().length;
  let a = Math.max(lead, Math.min(line.length, p.from.character)),
    b = p.to.line === p.from.line ? Math.max(a, Math.min(line.length, p.to.character)) : line.length;
  // (The list is narrow: the name is kept in sight, a few letters before it shown.)
  let start = lead,
    pre = "";
  if (a - start > 14) {
    start = a - 8;
    pre = "…";
  }
  a -= start;
  b -= start;
  const t = line.slice(start).trimEnd();
  return (
    <span className="cs-pk-text">
      {pre}
      {t.slice(0, a)}
      <mark>{t.slice(a, b)}</mark>
      {t.slice(b)}
    </span>
  );
}
