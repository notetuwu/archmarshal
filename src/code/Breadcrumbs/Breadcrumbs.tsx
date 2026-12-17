// The breadcrumbs above a file's text, as VS Code has them: the folders down to the file, the file, then the names
// the cursor is inside (a class, its method), from the file's language server; without a server running for the
// file, they stop at the file. Each part opens the kit's .menu of what's beside it: a folder's or the file's the
// entries of the folder it's in (a folder there opens in the same menu), a name's the other names at its level. They
// can be hidden (Settings → Code editor, or "Show or hide the breadcrumbs" in the palette). Styles: css/nav.css.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { ChevronRight } from "lucide-react";
import type { Editors } from "../cm";
import type { Sym } from "../lsp";
import type { CursorStore } from "../cursorPos";
import { baseName, fileKind } from "../files";
import { SYM_KINDS, chainAt, type Menu, type MenuOf } from "./symbols";
import { CrumbMenu } from "./CrumbMenu";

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
