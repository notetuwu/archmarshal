// The Problems tab of the code view's side bar, as VS Code's Problems panel: every error and warning the language
// servers found, by file (errors first), each with its mark, its message, who found it ("ts 2322") and where. A click
// opens the file there. A field filters by words, and a switch shows the errors only.
//
// What it covers: the open files, as they're typed in, and every file the language servers report on by themselves.
// A server that answers for any file (TypeScript's) is started for the folder and asked about each of its files that
// isn't open (lsp.ts, `project`); the server lists the files (server/code/problems.ts). When that isn't the whole
// folder, one line says what is. It keeps up as the servers report, and as files change on disk (the model's turn).
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ChevronsDownUp, ChevronsUpDown, CircleX } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatNumber } from "../../../i18n/format";
import { kept } from "../../files";
import type { Problem } from "../../lsp";
import { FindField } from "../FindField";
import type { SideProps } from "../types";
import { problemKeys } from "./problem-keys";
import { buildRows, MAX_ROWS, type Row } from "./problem-rows";
import { ProblemRow } from "./ProblemRow";
import { ProblemsSum } from "./ProblemsSum";
import { useProblemsFeed } from "./useProblemsFeed";

/** The code view calls a tab as a plain function, so the tab itself is a component of its own under it. */
export function ProblemsPanel(props: SideProps) {
  return <Problems {...props} />;
}

function Problems({ roots, active, open, editors, wake, changeN, shown, hidden, badge }: SideProps) {
  const { t } = useTranslation("codeTools");
  const { list, reach, listed } = useProblemsFeed({ roots, editors, wake, changeN, shown });
  const [query, setQuery] = useState("");
  const [errorsOnly, setErrorsOnly] = useState(() => kept.get<boolean>("code-problems-errors", false) === true);
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const [sel, setSel] = useState("");
  const listEl = useRef<HTMLDivElement>(null),
    findEl = useRef<HTMLInputElement>(null);
  const now = useRef({ badge });
  now.current = { badge };

  const errors = useMemo(() => list.filter((p) => p.severity === "error").length, [list]);
  const warnings = useMemo(() => list.filter((p) => p.severity === "warning").length, [list]);
  const hints = list.length - errors - warnings;
  useEffect(() => {
    now.current.badge(errors + warnings);
  }, [errors, warnings]);

  // ---- What's listed: by file, the files with errors first; in a file, errors first, then by place ----
  const q = query.trim().toLowerCase();
  const rows = useMemo(() => buildRows(list, errorsOnly, q, folded), [list, errorsOnly, q, folded]);
  const drawn = rows.rows.length > MAX_ROWS ? rows.rows.slice(0, MAX_ROWS) : rows.rows;

  const fold = (id: string, to?: boolean) =>
    setFolded((f) => {
      const n = new Set(f),
        isOpen = !f.has(id);
      if (to ?? !isOpen) n.delete(id);
      else n.add(id);
      return n;
    });
  const files = rows.rows.filter((r): r is Extract<Row, { t: "file" }> => r.t === "file");
  const allFolded = files.length > 0 && files.every((r) => !r.open);
  const foldAll = () => setFolded(allFolded ? new Set() : new Set(files.map((r) => r.id)));
  const go = (p: Problem) => open(p.path, { line: p.line, col: p.col });

  // ---- The keyboard: arrows through the rows, Enter goes there or folds ----
  useEffect(() => {
    if (sel) listEl.current?.querySelector(".cs-row.sel")?.scrollIntoView({ block: "nearest" });
  }, [sel]);
  const keys = (e: KeyboardEvent) => problemKeys(e, { drawn, sel, setSel, findEl, fold, go });
  const checking = reach.servers.some((r) => r.checking);

  return (
    <>
      <div className="pb-top">
        <FindField
          query={query}
          setQuery={setQuery}
          findEl={findEl}
          placeholder={t("problems.filterPlaceholder")}
          tip={t("problems.filterTip")}
          onFirst={() => {
            const r = drawn[0];
            if (r) {
              setSel(r.id);
              listEl.current?.focus();
            }
          }}
        />
        <button
          type="button"
          className={`icon-btn${errorsOnly ? " on" : ""}`}
          aria-pressed={errorsOnly}
          title={errorsOnly ? t("problems.showAllTip") : t("problems.errorsOnlyTip")}
          onClick={() => {
            setErrorsOnly(!errorsOnly);
            kept.set("code-problems-errors", !errorsOnly);
          }}
        >
          <CircleX />
        </button>
        <button
          type="button"
          className="icon-btn"
          disabled={!files.length}
          title={allFolded ? t("problems.expandAllTip") : t("problems.collapseAllTip")}
          onClick={foldAll}
        >
          {allFolded ? <ChevronsUpDown /> : <ChevronsDownUp />}
        </button>
      </div>
      <ProblemsSum
        errors={errors}
        warnings={warnings}
        hints={hints}
        checking={checking}
        reach={reach}
        ready={!!editors}
        listed={listed}
      />
      {!list.length ? (
        <div className="cs-note">
          <span>{!editors || (checking && !listed) ? t("problems.looking") : t("problems.none")}</span>
        </div>
      ) : !drawn.length ? (
        <div className="cs-note">
          <span>{q ? t("problems.noMatch", { query: query.trim() }) : t("problems.noErrors")}</span>
        </div>
      ) : (
        <div
          ref={listEl}
          className="cs-tree pb-tree"
          role="tree"
          tabIndex={0}
          aria-label={t("problems.aria")}
          onKeyDown={keys}
          onClick={() => listEl.current?.focus({ preventScroll: true })}
          onFocus={(e) => {
            if (!sel && drawn[0] && e.target === e.currentTarget && e.currentTarget.matches(":focus-visible"))
              setSel(drawn[0].id);
          }}
        >
          {drawn.map((r) => (
            <ProblemRow
              key={r.id}
              r={r}
              sel={sel}
              active={active}
              hidden={hidden}
              setSel={setSel}
              fold={fold}
              go={go}
            />
          ))}
          {rows.rows.length > MAX_ROWS && (
            <div className="cs-row note">
              <span className="cs-label">
                {t("problems.moreRows", {
                  count: rows.rows.length - MAX_ROWS,
                  n: formatNumber(rows.rows.length - MAX_ROWS),
                })}
              </span>
            </div>
          )}
        </div>
      )}
    </>
  );
}
