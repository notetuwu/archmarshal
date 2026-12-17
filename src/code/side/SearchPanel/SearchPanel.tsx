// The side bar's Search tab: search in all files of the project's folders, and replace. What to find (with switches
// for capitals, whole words and regular expressions), what to put in its place, and behind "more" which files to
// look in and which to leave out. It searches as you type, a moment after the last key; a search still under way is
// dropped for the newer one. The server finds (server/code/search.ts), and is given the text of the files open in
// the editor, so those are searched as they are there, saved or not. Replacing changes open files in the editor (it
// can be undone there, and isn't saved yet) and the others on disk (search-core.ts).
//
// The parts: useSearch (searching), useSeed (what comes in from elsewhere), useReplace, useFit, search-keys, and the
// pieces drawn: SearchFields, SearchNotes and the rows (SearchRows).
import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { kept } from "../../files";
import { wrongWith, type Ask } from "../search-core";
import type { SideProps } from "../types";
import { searchKeys } from "./search-keys";
import { idOf, type Opts } from "./search-shared";
import { SearchFields } from "./SearchFields";
import { SearchNotes } from "./SearchNotes";
import { SearchFileRow, SearchMatchRow } from "./SearchRows";
import { useFit } from "./useFit";
import { useReplace } from "./useReplace";
import { useSearch } from "./useSearch";
import { useSearchList } from "./useSearchList";
import { useSeed } from "./useSeed";

// (The code view calls a tab's panel as a plain function, so the panel itself is a component inside it.)
export function SearchPanel(props: SideProps) {
  return <SearchTab {...props} />;
}

function SearchTab({ roots, active, open, editors, say, changeN, shown, hidden, badge }: SideProps) {
  const { t } = useTranslation("codeTools");
  const [query, setQuery] = useState("");
  const [to, setTo] = useState("");
  const [opts, setOpts] = useState<Opts>(() => ({
    matchCase: false,
    wholeWord: false,
    regex: false,
    ...kept.get<Partial<Opts>>("code-search-opts", {}),
  }));
  const [more, setMore] = useState(() => kept.get("code-search-more", false));
  const [include, setInclude] = useState(""),
    [exclude, setExclude] = useState("");
  const queryEl = useRef<HTMLInputElement>(null),
    listEl = useRef<HTMLDivElement>(null);

  const ask = useMemo<Ask>(() => ({ query, ...opts }), [query, opts]);
  const wrong = useMemo(() => wrongWith(ask), [ask]);
  const { found, busy, error, searchNow, atOnce } = useSearch({
    shown,
    roots,
    editors,
    changeN,
    badge,
    ask,
    wrong,
    include,
    exclude,
  });
  const { seed, byPointer } = useSeed({ shown, editors, active, query, setQuery, queryEl, listEl, atOnce, searchNow });
  const { replacing, replace, replaceAll } = useReplace({ editors, say, ask, to, found, searchNow });
  const flip = (k: keyof Opts) => {
    atOnce.current = true;
    setOpts((o) => {
      const n = { ...o, [k]: !o[k] };
      kept.set("code-search-opts", n);
      return n;
    });
    queryEl.current?.focus();
  };

  const { rows, at, go, fold, folded, setFolded, pick } = useSearchList(found, listEl, open);
  const listKeys = (e: KeyboardEvent) =>
    searchKeys(e, { rows, at, to, folded, go, fold, pick, replace, listEl, queryEl });
  const allFolded = !!found?.groups.length && found.groups.every((g) => folded.has(g.key));
  const fit = useFit(listEl, !!rows.length, to);
  const fieldKeys = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter" && e.ctrlKey && e.altKey) {
      e.preventDefault();
      replaceAll();
    } else if (e.key === "Enter") {
      e.preventDefault();
      searchNow();
    } else if (e.key === "ArrowDown" && rows.length) {
      e.preventDefault();
      listEl.current?.focus();
      go(at < 0 ? 0 : at);
    }
  };

  return (
    <div className="srch">
      <SearchFields
        query={query}
        setQuery={setQuery}
        queryEl={queryEl}
        fieldKeys={fieldKeys}
        seed={seed}
        byPointer={byPointer}
        opts={opts}
        flip={flip}
        wrong={wrong}
        to={to}
        setTo={setTo}
        canReplace={!!found?.count}
        replacing={replacing}
        replaceAll={replaceAll}
        more={more}
        setMore={setMore}
        include={include}
        setInclude={setInclude}
        exclude={exclude}
        setExclude={setExclude}
      />
      <SearchNotes
        wrong={wrong}
        error={error}
        query={query}
        folders={roots.length}
        found={found}
        busy={busy}
        opts={opts}
        include={include}
        exclude={exclude}
        allFolded={allFolded}
        setFolded={setFolded}
        searchNow={searchNow}
      />
      {!wrong && !error && !!rows.length && (
        <div
          className="cs-tree srch-list"
          ref={listEl}
          tabIndex={0}
          role="tree"
          aria-label={t("search.resultsAria")}
          onKeyDown={listKeys}
          onFocus={(e) => {
            if (at < 0 && e.target === e.currentTarget && e.currentTarget.matches(":focus-visible")) go(0);
          }}
        >
          {rows.map((r, i) => {
            const on = i === at;
            return r.m ? (
              <SearchMatchRow
                key={idOf(r)}
                r={r}
                i={i}
                on={on}
                ask={ask}
                to={to}
                fit={fit}
                replacing={replacing}
                go={go}
                pick={pick}
                replace={replace}
              />
            ) : (
              <SearchFileRow
                key={r.g.key}
                g={r.g}
                i={i}
                on={on}
                shut={folded.has(r.g.key)}
                hidden={hidden}
                to={to}
                replacing={replacing}
                go={go}
                fold={fold}
                replace={replace}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
