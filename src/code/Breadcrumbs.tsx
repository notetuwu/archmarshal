// The breadcrumbs above a file's text, as VS Code has them: the folders down to the file, the file, then the names
// the cursor is inside (a class, its method), from the file's language server; without a server running for the
// file, they stop at the file. Each part opens the kit's .menu of what's beside it: a folder's or the file's the
// entries of the folder it's in (a folder there opens in the same menu), a name's the other names at its level. They
// can be hidden (Settings → Code editor, or "Show or hide the breadcrumbs" in the palette). Styles: css/nav.css.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ChevronRight, Folder } from "lucide-react";
import type { TreeEntry } from "../../shared/code";
import type { Editors } from "./cm";
import type { Sym } from "./lsp";
import type { CursorStore } from "./cursorPos";
import { baseName, fileKind, fuzzy, getTree, kept } from "./files";

// ---- Shown or not (remembered in the browser) ----
const KEY = "code-breadcrumbs";
let shown = kept.get(KEY, true);
const listeners = new Set<() => void>();
export const crumbsShown = () => shown;
export function setCrumbsShown(on: boolean) {
  shown = on;
  kept.set(KEY, on);
  for (const l of listeners) l();
}
export function useCrumbsShown() {
  return useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, crumbsShown);
}

/** Settings → Code editor → Breadcrumbs. */
export function BreadcrumbsSetting() {
  const { t } = useTranslation("code");
  const on = useCrumbsShown();
  return (
    <div className="box">
      <label className="check">
        <input type="checkbox" checked={on} onChange={(e) => setCrumbsShown(e.target.checked)} />{" "}
        {t("breadcrumbs.setting")}
      </label>
    </div>
  );
}

/** The protocol's kinds of name (SymbolKind, from 1), as the completion list names their glyphs. */
const SYM_KINDS = [
  "",
  "file",
  "module",
  "module",
  "module",
  "class",
  "method",
  "property",
  "field",
  "constructor",
  "enum",
  "interface",
  "function",
  "variable",
  "constant",
  "value",
  "value",
  "value",
  "value",
  "value",
  "value",
  "value",
  "enumMember",
  "struct",
  "event",
  "operator",
  "type",
];
const before = (a: { line: number; col: number }, b: { line: number; col: number }) =>
  a.line < b.line || (a.line === b.line && a.col <= b.col);
const inside = (s: Sym, at: { line: number; col: number }) => before(s.from, at) && before(at, s.to);
/** The names the cursor is inside, outermost first, with the list each is one of. A server that gives a flat list
 *  (no nesting) is nested here by what covers what. */
function chainAt(syms: Sym[], at: { line: number; col: number }): { sym: Sym; level: Sym[] }[] {
  const flat = syms.every((s) => !s.kids.length);
  if (flat) {
    const around = syms
      .filter((s) => inside(s, at))
      .sort((a, b) => (before(a.from, b.from) && before(b.to, a.to) ? -1 : 1));
    return around.map((sym, i) => ({
      sym,
      level:
        i === 0
          ? syms.filter((s) => !syms.some((o) => o !== s && before(o.from, s.from) && before(s.to, o.to)))
          : syms.filter(
              (s) => s !== around[i - 1] && before(around[i - 1].from, s.from) && before(s.to, around[i - 1].to),
            ),
    }));
  }
  const out: { sym: Sym; level: Sym[] }[] = [];
  let level = syms;
  for (;;) {
    const s = level.find((x) => inside(x, at));
    if (!s) return out;
    out.push({ sym: s, level });
    level = s.kids;
  }
}

type MenuOf = { kind: "dir"; dir: string; mark?: string } | { kind: "sym"; list: Sym[]; mark: Sym };
type Menu = { x: number; y: number } & MenuOf;
export interface CrumbsProps {
  /** The file (as the code view names it), and its folder and path there. */
  path: string;
  at: { root: string; rel: string; prefix: string };
  editors: Editors;
  cursor: CursorStore;
  /** A number that changes with the text, and what its language server is doing (the names are asked for again). */
  rev?: number;
  lsp?: string;
  /** Opens a file of the folder (`prefix` + its path there). */
  open: (path: string) => void;
}

export function Breadcrumbs({ path, at, editors, cursor, rev, lsp, open }: CrumbsProps) {
  const { t } = useTranslation("code");
  const bar = useRef<HTMLElement>(null);
  const [syms, setSyms] = useState<Sym[] | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  // Where the cursor is in this file (its own editor's, so a pane that isn't in front keeps its own).
  const place = useSyncExternalStore(cursor.sub, () => {
    const p = editors.place(path);
    return p ? `${p.line}:${p.col}` : "";
  });
  useEffect(() => {
    setSyms(null);
  }, [path]);
  useEffect(() => {
    if (lsp !== "ready") {
      setSyms(null);
      return;
    }
    let on = true;
    const t = window.setTimeout(() => {
      editors.symbols(path).then(
        (s) => {
          if (on) setSyms(s);
        },
        () => {},
      );
    }, 300);
    return () => {
      on = false;
      clearTimeout(t);
    };
  }, [path, rev, lsp, editors]);
  const chain = useMemo(() => {
    if (!syms || !place) return [];
    const [line, col] = place.split(":").map(Number);
    return chainAt(syms, { line, col });
  }, [syms, place]);
  // The end (the file and the names) stays in sight when it's longer than the pane is wide.
  useLayoutEffect(() => {
    const b = bar.current;
    if (b) b.scrollLeft = b.scrollWidth;
  }, [path, chain.length]);

  const dirs = at.rel.split("/").slice(0, -1);
  const rootName = at.prefix ? at.prefix.replace(/^\[(.*)\]\/$/, "$1") : "";
  const { Icon, tint } = fileKind(baseName(path));
  const opener = (m: MenuOf) => (e: React.MouseEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setMenu((was) =>
      was && was.x === Math.round(r.left)
        ? null
        : ({ ...m, x: Math.round(r.left), y: Math.round(r.bottom + 2) } as Menu),
    );
  };
  const glyph = (s: Sym) => {
    const k = SYM_KINDS[s.kind] || "text",
      g = editors.glyph(k);
    return (
      <span
        className={`cmp-ico k-${k}`}
        title={g.name}
        dangerouslySetInnerHTML={{ __html: `<svg viewBox="0 0 16 16" aria-hidden="true">${g.svg}</svg>` }}
      />
    );
  };
  const sep = <ChevronRight className="cs-crumb-sep" aria-hidden />;

  return (
    <nav className="cs-crumbs" ref={bar} aria-label={t("breadcrumbs.aria")}>
      {rootName && (
        <>
          <button
            type="button"
            className={`cs-crumb${menu?.kind === "dir" && menu.dir === "" && !menu.mark ? " on" : ""}`}
            title={at.root}
            onClick={opener({ kind: "dir", dir: "" })}
          >
            {rootName}
          </button>
          {sep}
        </>
      )}
      {dirs.map((name, i) => {
        const dir = dirs.slice(0, i + 1).join("/");
        return (
          <span key={dir} className="cs-crumb-part">
            <button
              type="button"
              className={`cs-crumb${menu?.kind === "dir" && menu.mark === dir ? " on" : ""}`}
              title={`${at.prefix}${dir}`}
              onClick={opener({ kind: "dir", dir: dirs.slice(0, i).join("/"), mark: dir })}
            >
              {name}
            </button>
            {sep}
          </span>
        );
      })}
      <button
        type="button"
        className={`cs-crumb file${menu?.kind === "dir" && menu.mark === at.rel ? " on" : ""}`}
        title={path}
        onClick={opener({ kind: "dir", dir: dirs.join("/"), mark: at.rel })}
      >
        <Icon className={`cs-ico${tint ? ` t-${tint}` : ""}`} />
        {baseName(path)}
      </button>
      {chain.map(({ sym, level }) => (
        <span key={`${sym.name}:${sym.from.line}`} className="cs-crumb-part">
          {sep}
          <button
            type="button"
            className={`cs-crumb sym${menu?.kind === "sym" && menu.mark === sym ? " on" : ""}`}
            title={`${sym.name}${sym.detail ? ` ${sym.detail}` : ""}`}
            onClick={opener({ kind: "sym", list: level, mark: sym })}
          >
            {glyph(sym)}
            {sym.name}
          </button>
        </span>
      ))}
      {menu &&
        createPortal(
          <CrumbMenu
            menu={menu}
            root={at.root}
            rootName={rootName || baseName(at.root)}
            glyph={glyph}
            onClose={(back) => {
              setMenu(null);
              if (back) editors.focus(path);
            }}
            onDir={(dir) => setMenu({ ...menu, kind: "dir", dir, mark: undefined })}
            onFile={(rel) => {
              setMenu(null);
              open(at.prefix + rel);
            }}
            onSym={(s) => {
              setMenu(null);
              editors.select(path, s.at.line, s.at.col);
            }}
          />,
          document.body,
        )}
    </nav>
  );
}

/** The menu of one part: a folder's entries, or the names at one level. Typing finds one when there are more than 8;
 *  the arrows move, Enter goes there, Escape closes it. */
function CrumbMenu({
  menu,
  root,
  rootName,
  glyph,
  onClose,
  onDir,
  onFile,
  onSym,
}: {
  menu: Menu;
  root: string;
  rootName: string;
  glyph: (s: Sym) => React.ReactNode;
  onClose: (back: boolean) => void;
  onDir: (dir: string) => void;
  onFile: (rel: string) => void;
  onSym: (s: Sym) => void;
}) {
  const { t } = useTranslation("code");
  const box = useRef<HTMLDivElement>(null);
  const [entries, setEntries] = useState<TreeEntry[] | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const dir = menu.kind === "dir" ? menu.dir : null;
  useEffect(() => {
    if (dir == null) return;
    let on = true;
    setEntries(null);
    setError("");
    setQuery("");
    getTree(root, dir).then(
      (t) => {
        if (on) setEntries(t.entries);
      },
      (e) => {
        if (on) setError((e as Error).message);
      },
    );
    return () => {
      on = false;
    };
  }, [root, dir]);
  // Closes on a click elsewhere, when the window loses the keyboard, or changes size.
  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest?.(".cs-crumb")) onClose(false);
    };
    const gone = () => onClose(false);
    document.addEventListener("mousedown", down, true);
    window.addEventListener("blur", gone);
    window.addEventListener("resize", gone);
    return () => {
      document.removeEventListener("mousedown", down, true);
      window.removeEventListener("blur", gone);
      window.removeEventListener("resize", gone);
    };
  }, [onClose]);

  type Row = {
    key: string;
    label: string;
    small?: string;
    icon: React.ReactNode;
    on: boolean;
    go: () => void;
    dim?: boolean;
  };
  const rows: Row[] =
    menu.kind === "sym"
      ? menu.list.map((s) => ({
          key: `${s.name}:${s.from.line}:${s.from.col}`,
          label: s.name,
          small: s.detail,
          icon: glyph(s),
          on: s === menu.mark,
          go: () => onSym(s),
        }))
      : (entries || []).map((e) => {
          const k = fileKind(e.name);
          return {
            key: e.path,
            label: e.name,
            icon: e.dir ? (
              <Folder className="cs-ico dir" />
            ) : (
              <k.Icon className={`cs-ico${k.tint ? ` t-${k.tint}` : ""}`} />
            ),
            on: e.path === menu.mark,
            dim: e.ignored,
            go: () => (e.dir ? onDir(e.path) : onFile(e.path)),
          };
        });
  const many = rows.length > 8 || !!query;
  const q = query.trim();
  const shown = q
    ? rows
        .map((r) => ({ r, s: fuzzy(q, r.label) }))
        .filter((x) => x.s >= 0)
        .sort((a, b) => b.s - a.s)
        .map((x) => x.r)
    : rows;
  // The part's own entry is chosen at first (and the best fit once something is typed).
  const listKey = `${menu.kind}|${dir}|${entries ? entries.length : -1}|${q}`;
  useEffect(() => {
    const i = q ? 0 : shown.findIndex((r) => r.on);
    setAt(i >= 0 ? i : 0);
  }, [listKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    box.current?.querySelector(".menu-item.sel")?.scrollIntoView({ block: "nearest" });
  }, [at, listKey]);
  useEffect(() => {
    (box.current?.querySelector<HTMLElement>(".menu-find") || box.current)?.focus();
  }, [many, dir]);
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setAt((i) => (shown.length ? (i + (e.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length : 0));
    } else if (e.key === "Home" && !many) {
      e.preventDefault();
      setAt(0);
    } else if (e.key === "End" && !many) {
      e.preventDefault();
      setAt(shown.length - 1);
    } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      shown[at]?.go();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose(true);
    } else if (e.key === "Backspace" && !query && dir) {
      e.preventDefault();
      onDir(dir.split("/").slice(0, -1).join("/"));
    }
  };
  const left = Math.max(8, Math.min(menu.x, window.innerWidth - 308));
  const parent = dir ? dir.split("/").slice(0, -1).join("/") : null;

  return (
    <div
      className="menu cs-ctx cs-crumbs-menu"
      ref={box}
      role="menu"
      tabIndex={-1}
      style={
        {
          left,
          top: menu.y,
          "--menu-room": `${Math.max(160, window.innerHeight - menu.y - 12)}px`,
        } as React.CSSProperties
      }
      onKeyDown={keys}
    >
      {many && (
        <input
          className="menu-find"
          value={query}
          spellCheck={false}
          placeholder={menu.kind === "sym" ? t("breadcrumbs.findSymbol") : t("breadcrumbs.findFile")}
          aria-label={menu.kind === "sym" ? t("breadcrumbs.findSymbol") : t("breadcrumbs.findFile")}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}
      {dir != null && (
        <div className="menu-head">
          <span title={`${root}${dir ? `/${dir}` : ""}`}>{dir ? baseName(dir) : rootName}</span>
        </div>
      )}
      <div className="menu-list">
        {parent != null && !query && (
          <button type="button" className="menu-item" title={t("breadcrumbs.upTip")} onClick={() => onDir(parent)}>
            <ArrowLeft />
            <span className="grow">{parent ? baseName(parent) : rootName}</span>
          </button>
        )}
        {shown.map((r, i) => (
          <button
            type="button"
            key={r.key}
            role="menuitem"
            className={`menu-item${i === at ? " sel" : ""}${r.on ? " on" : ""}${r.dim ? " dim" : ""}`}
            onMouseMove={() => {
              if (i !== at) setAt(i);
            }}
            onClick={r.go}
          >
            {r.icon}
            <span className="grow">{r.label}</span>
            {r.small && <span className="cap">{r.small}</span>}
          </button>
        ))}
        {dir != null && !entries && !error && <div className="menu-empty">{t("breadcrumbs.loading")}</div>}
        {error && <div className="menu-empty">{t("breadcrumbs.error", { error })}</div>}
        {(entries || menu.kind === "sym") && !shown.length && (
          <div className="menu-empty">
            {query
              ? t("breadcrumbs.noMatches")
              : menu.kind === "sym"
                ? t("breadcrumbs.noSymbols")
                : t("breadcrumbs.emptyFolder")}
          </div>
        )}
      </div>
    </div>
  );
}
