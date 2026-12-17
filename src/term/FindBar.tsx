// The bar that finds in a terminal (Ctrl+F): the words, how many matches, case, previous, next, close (useFind.ts).
import { useTranslation } from "react-i18next";
import { ArrowDown, ArrowUp, CaseSensitive, Search, X } from "lucide-react";
import type { Find } from "./useFind";

export function FindBar({ f }: { f: Find }) {
  const { t: tr } = useTranslation("projects");
  const { q, setQ, caseOn, setCaseOn, hits, at, findBox, search, step, endFind } = f;
  return (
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
        {q ? (hits.length ? tr("term.findCount", { n: hits.length - at, of: hits.length }) : tr("term.findNone")) : ""}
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
  );
}
