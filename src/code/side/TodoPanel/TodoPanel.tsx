// The To-dos tab of the code view's side bar: what's left to do in the folder, as the Todo Tree extension lists it.
// At the top the problems the language servers found in the open files; under them every TODO, FIXME, BUG, HACK, XXX
// and NOTE in a comment and every "[ ]" and "[x]" box (in Markdown and in comments), as a tree by file or grouped by
// kind. A click goes to the line; a click on a box ticks it in the file: in the editor when the file is open there,
// else on disk. The server (server/code/todos/) reads through the folders and sends the lines that could be a
// to-do; what they are is decided here (todo-scan.ts), and for a file that's open the editor's text counts, not the
// disk's, so the list follows what's typed. A folder or a file can be ignored from its right-click menu: what's in it
// is left out of the list, the counts and the badge (remembered per folder, in the browser) and listed under
// "Ignored" at the bottom, where it's brought back.
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { LoaderCircle, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { kept } from "../../files";
import type { SideProps } from "../types";
import { KIND, KINDS, MAX_ROWS } from "./todo-kinds";
import { todoKeys } from "./todo-keys";
import { buildRows } from "./todo-rows";
import type { Item, Menu, Row } from "./todo-types";
import { TodoIgnored } from "./TodoIgnored";
import { menuFor, TodoMenu } from "./TodoMenu";
import { type OpenMenu } from "./TodoRow";
import { TodoTree } from "./TodoTree";
import { TodoTop } from "./TodoTop";
import { useIgnored } from "./useIgnored";
import { useTodoScan } from "./useTodoScan";
import { useKindsOff, useTodoFolds } from "./useTodoFilters";
import { useTodoLists } from "./useTodoLists";
import { useTodoTick } from "./useTodoTick";

/** The code view calls a tab as a plain function, so the tab itself is a component of its own under it. */
export function TodoPanel(props: SideProps) {
  return <Todos {...props} />;
}

function Todos({ root, roots, active, open, editors, say, changeN, shown, hidden, badge }: SideProps) {
  const { t } = useTranslation("codeTools");
  const [query, setQuery] = useState("");
  const [byKind, setByKind] = useState(() => kept.get<string>("code-todo-group", "file") === "kind");
  const { off, toggleKind } = useKindsOff();
  const [sel, setSel] = useState("");
  const listEl = useRef<HTMLDivElement>(null),
    findEl = useRef<HTMLInputElement>(null);
  const { ignored, keepIgnored, ignoredBy, ignore } = useIgnored(root);
  const [menu, setMenu] = useState<Menu | null>(null);
  const now = useRef({ roots, badge });
  now.current = { roots, badge };

  /** Which folder a file of the view is in, and its path there. */
  const where = useCallback((path: string) => {
    const r =
      now.current.roots.find((x) => x.prefix && path.startsWith(x.prefix)) || now.current.roots.find((x) => !x.prefix);
    return r ? { root: r.path, rel: path.slice(r.prefix.length) } : null;
  }, []);

  const { disk, setDisk, state, live, allProblems, scan, look } = useTodoScan({ roots, editors, changeN, shown });

  // ---- What's listed: every file's to-dos (the editor's for an open one), then what the field and the switches leave ----
  const { everything, todos, problems, leftOut, counts, left } = useTodoLists(
    disk,
    live,
    allProblems,
    ignored,
    ignoredBy,
  );
  useEffect(() => {
    if (disk) now.current.badge(left);
  }, [left, disk]);

  const q = query.trim().toLowerCase();
  const passes = useCallback(
    (i: Item) =>
      !off.includes(i.kind) &&
      (!q ||
        i.text.toLowerCase().includes(q) ||
        i.path.toLowerCase().includes(q) ||
        t(KIND[i.kind].name).toLowerCase().includes(q)),
    [off, q, t],
  );
  const { shut, setShut, fold } = useTodoFolds(q);
  const rows = useMemo(() => {
    const isOpen = (id: string) => !shut.has(id);
    return buildRows({ todos, problems, passes, byKind, isOpen, roots, t });
  }, [todos, problems, passes, byKind, shut, roots, t]);
  const drawn = rows.length > MAX_ROWS ? rows.slice(0, MAX_ROWS) : rows;

  // ---- What a click does ----
  const go = (i: Item) => open(i.path, { line: i.line, col: i.col });
  const tick = useTodoTick({ editors, say, look, scan, where, setDisk });

  const folds = rows.filter((r): r is Extract<Row, { open: boolean }> => "open" in r && r.t !== "sec");
  const allFolded = folds.length > 0 && folds.every((r) => !r.open);
  const foldAll = () =>
    setShut((f) => {
      if (allFolded) return new Set([...f].filter((id) => id.startsWith("s:")));
      const n = new Set(f);
      if (byKind) for (const k of KINDS) n.add(`k:${k.id}`);
      else for (const p of new Set(todos.map((i) => i.path))) n.add(`f:${p}`);
      for (const p of new Set(problems.map((i) => i.path))) n.add(`pf:${p}`);
      return n;
    });

  // ---- The right-click menu: go there, ignore it, copy its path ----
  const openMenu: OpenMenu = (e, r, keys = false) => {
    const m = menuFor(e, r, keys, listEl);
    if (!m) return;
    setSel(r.id);
    setMenu(m);
  };

  // ---- The keyboard: arrows through the rows, Enter goes there or folds, Space ticks a box ----
  useEffect(() => {
    if (sel) listEl.current?.querySelector(".cs-row.sel, .td-sec.sel")?.scrollIntoView({ block: "nearest" });
  }, [sel]);
  const keys = (e: KeyboardEvent) => todoKeys(e, { list: drawn, sel, setSel, findEl, fold, go, tick, openMenu });

  const kinds = KINDS.filter((k) => counts[k.id]);
  const nothing = !todos.length && !problems.length;
  const allIgnored = nothing && (everything.length > 0 || allProblems.length > 0);
  return (
    <>
      <TodoTop
        query={query}
        setQuery={setQuery}
        findEl={findEl}
        onFirst={() => {
          const r = drawn[0];
          if (r) {
            setSel(r.id);
            listEl.current?.focus();
          }
        }}
        byKind={byKind}
        setByKind={setByKind}
        canFold={folds.length > 0}
        allFolded={allFolded}
        foldAll={foldAll}
        busy={state.busy}
        scan={scan}
        kinds={kinds}
        off={off}
        counts={counts}
        toggleKind={toggleKind}
      />
      {state.error && (
        <div className="cs-note warn">
          <TriangleAlert />
          <span>{t("todo.scanError", { error: state.error })}</span>
          <button type="button" className="link-btn" onClick={() => void scan()}>
            {t("common:actions.tryAgain")}
          </button>
        </div>
      )}
      {!disk && !state.error ? (
        <div className="cs-note">
          <LoaderCircle className="spin" />
          <span>{t("todo.scanning")}</span>
        </div>
      ) : nothing && !state.error ? (
        <div className="cs-note">
          <span>{allIgnored ? t("todo.onlyIgnored") : t("todo.empty")}</span>
        </div>
      ) : !drawn.length && !nothing ? (
        <div className="cs-note">
          <span>{q ? t("todo.noMatch", { query: query.trim() }) : t("todo.allHidden")}</span>
        </div>
      ) : (
        <TodoTree
          listEl={listEl}
          drawn={drawn}
          total={rows.length}
          more={!!disk?.more}
          keys={keys}
          sel={sel}
          active={active}
          hidden={hidden}
          setSel={setSel}
          fold={fold}
          openMenu={openMenu}
          go={go}
          tick={tick}
        />
      )}
      {(!disk && !state.error) || nothing || !drawn.length ? <div className="td-fill" /> : null}
      {ignored.length > 0 && (
        <TodoIgnored ignored={ignored} keepIgnored={keepIgnored} leftOut={leftOut} roots={roots} />
      )}
      <TodoMenu
        menu={menu}
        setMenu={setMenu}
        listEl={listEl}
        where={where}
        go={go}
        tick={tick}
        open={open}
        say={say}
        ignore={ignore}
      />
    </>
  );
}
