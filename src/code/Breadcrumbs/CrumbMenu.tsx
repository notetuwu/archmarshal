// The menu a breadcrumb opens: a folder's entries, or the names at one level.
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft } from "lucide-react";
import type { TreeEntry } from "../../../shared/code";
import type { Sym } from "../lsp";
import { baseName, fuzzy, getTree } from "../files";
import type { Menu } from "./symbols";
import { rowsOf } from "./menuRows";

/** The menu of one part: a folder's entries, or the names at one level. Typing finds one when there are more than 8;
 *  the arrows move, Enter goes there, Escape closes it. */
export function CrumbMenu({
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

  const rows = rowsOf(menu, entries, glyph, { onSym, onDir, onFile });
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
