// One row of the To-dos tab's list: a section, a folder, a file, a kind, or a to-do (a box ticks it).
import type { ReactNode } from "react";
import { ChevronRight, Folder, Lock } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatNumber } from "../../../i18n/format";
import { baseName, dirName, fileKind } from "../../files";
import type { SideProps } from "../types";
import { isBox, ITEMS, KIND } from "./todo-kinds";
import type { Item, Row } from "./todo-types";

/** What a right click (or the menu key) on a row hands over. */
export type OpenMenu = (
  e: { preventDefault(): void; stopPropagation(): void; clientX?: number; clientY?: number },
  r: Row,
  keys?: boolean,
) => void;

const guides = (depth: number) => Array.from({ length: depth }, (_, i) => <i key={i} className="cs-guide" />);

export function TodoRow({
  r,
  sel,
  active,
  hidden,
  setSel,
  fold,
  openMenu,
  go,
  tick,
}: Pick<SideProps, "active" | "hidden"> & {
  r: Row;
  sel: string;
  setSel: (id: string) => void;
  fold: (id: string) => void;
  openMenu: OpenMenu;
  go: (i: Item) => void;
  tick: (i: Item) => Promise<void>;
}): ReactNode {
  const { t } = useTranslation("codeTools");
  /** "3 items", "1 FIXME": a count with its word (`key`: a plural key). */
  const count = (n: number, key: string) => t(key, { count: n, n: formatNumber(n) });
  const on = r.id === sel ? " sel" : "";
  switch (r.t) {
    case "sec":
      return (
        <div
          key={r.id}
          role="treeitem"
          aria-expanded={r.open}
          className={`td-sec${on}`}
          title={r.open ? t("git.group.collapseTip") : t("git.group.expandTip")}
          onClick={() => {
            setSel(r.id);
            fold(r.id);
          }}
        >
          <ChevronRight className={`cs-chev${r.open ? " open" : ""}`} />
          <span>{r.name}</span>
          <b>{formatNumber(r.n)}</b>
        </div>
      );
    case "dir":
      return (
        <div
          key={r.id}
          role="treeitem"
          aria-expanded={r.open}
          className={`cs-row${on}`}
          title={`${r.title}\n${count(r.n, ITEMS)}${r.path ? `\n${t("todo.ignoreHint")}` : ""}`}
          onClick={() => {
            setSel(r.id);
            fold(r.id);
          }}
          onContextMenu={(e) => openMenu(e, r)}
        >
          {guides(r.depth)}
          <ChevronRight className={`cs-chev${r.open ? " open" : ""}`} />
          <Folder className="cs-ico dir" />
          <span className="cs-label">{r.name}</span>
          <b className="td-n">{formatNumber(r.n)}</b>
        </div>
      );
    case "file": {
      const { Icon, tint } = fileKind(r.path),
        dir = dirName(r.path),
        flat = r.id.startsWith("pf:");
      return (
        <div
          key={r.id}
          role="treeitem"
          aria-expanded={r.open}
          className={`cs-row${r.path === active ? " on" : ""}${on}`}
          title={`${r.path}\n${count(r.n, ITEMS)}\n${t("todo.ignoreHint")}`}
          onClick={() => {
            setSel(r.id);
            fold(r.id);
          }}
          onContextMenu={(e) => openMenu(e, r)}
        >
          {guides(r.depth)}
          <ChevronRight className={`cs-chev${r.open ? " open" : ""}`} />
          <Icon className={`cs-ico${tint ? ` t-${tint}` : ""}`} />
          <span className="cs-label">
            {baseName(r.path)}
            {flat && dir && <small> {dir}</small>}
          </span>
          {hidden?.(r.path) && (
            <span className="cs-lock" title={t("problems.hiddenTip")}>
              <Lock />
            </span>
          )}
          <b className="td-n">{formatNumber(r.n)}</b>
        </div>
      );
    }
    case "kind": {
      const k = KIND[r.kind];
      return (
        <div
          key={r.id}
          role="treeitem"
          aria-expanded={r.open}
          className={`cs-row${on}`}
          title={count(r.n, k.count)}
          onClick={() => {
            setSel(r.id);
            fold(r.id);
          }}
        >
          <ChevronRight className={`cs-chev${r.open ? " open" : ""}`} />
          <k.Icon className={`cs-ico td-k-${k.id}`} />
          <span className="cs-label">{t(k.group)}</span>
          <b className="td-n">{formatNumber(r.n)}</b>
        </div>
      );
    }
    case "item": {
      const i = r.item,
        k = KIND[i.kind],
        box = isBox(i);
      return (
        <div
          key={r.id}
          role="treeitem"
          className={`cs-row td-item${i.kind === "done" ? " done" : ""}${on}`}
          title={`${i.path}:${i.line}\n${t(k.name)}${i.text ? `: ${i.text}` : ""}`}
          onClick={() => {
            setSel(r.id);
            go(i);
          }}
          onContextMenu={(e) => openMenu(e, r)}
        >
          {guides(r.depth)}
          {box ? (
            <input
              type="checkbox"
              className="td-box"
              tabIndex={-1}
              checked={i.kind === "done"}
              aria-label={i.kind === "done" ? t("todo.untick") : t("todo.tick")}
              title={i.kind === "done" ? t("todo.untick") : t("todo.tick")}
              onClick={(e) => e.stopPropagation()}
              onChange={() => {
                setSel(r.id);
                void tick(i);
              }}
            />
          ) : (
            <k.Icon className={`cs-ico td-k-${k.id}`} />
          )}
          <span className="cs-label">{i.text || <em>{t(k.name)}</em>}</span>
          <small>{r.where ? `${baseName(i.path)}:${i.line}` : i.line}</small>
        </div>
      );
    }
  }
}
