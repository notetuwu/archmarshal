// The To-dos tab's right-click menu: go to the line, tick the box, open the file, ignore it, copy its path. It
// closes on a click elsewhere, Escape, or when the window loses the pointer; opened from the keyboard, the keyboard
// is in it.
import type { Dispatch, RefObject, SetStateAction } from "react";
import { Copy, CornerDownRight, EyeOff, FolderOpen, SquareCheckBig, SquareDashed, type LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Item as Entry, Pop } from "../../../ContextMenu";
import { baseName } from "../../files";
import type { SideProps } from "../types";
import { isBox } from "./todo-kinds";
import type { Item, Menu, Row } from "./todo-types";

export function TodoMenu({
  menu,
  setMenu,
  listEl,
  where,
  go,
  tick,
  open,
  say,
  ignore,
}: Pick<SideProps, "open" | "say"> & {
  menu: Menu | null;
  setMenu: Dispatch<SetStateAction<Menu | null>>;
  listEl: RefObject<HTMLDivElement | null>;
  where: (path: string) => { root: string; rel: string } | null;
  go: (i: Item) => void;
  tick: (i: Item) => Promise<void>;
  ignore: (path: string, dir: boolean) => void;
}) {
  const { t } = useTranslation("codeTools");
  const closeMenu = (back = true) => {
    setMenu(null);
    if (back) listEl.current?.focus({ preventScroll: true });
  };
  /** A path in full, as the computer writes it. */
  const fullPath = (path: string) => {
    const at = placeOf(path);
    if (!at) return path;
    const win = at.root.includes("\\"),
      base = at.root.replace(/[\\/]+$/, "");
    return at.rel ? `${base}${win ? "\\" : "/"}${win ? at.rel.replace(/\//g, "\\") : at.rel}` : base;
  };
  /** Which folder a file or folder is in, and its path there ("" for a folder of the view itself). */
  const placeOf = (path: string) => {
    const at = where(`${path}/`);
    return at && { root: at.root, rel: at.rel.slice(0, -1) };
  };
  const copy = (text: string) => {
    navigator.clipboard?.writeText(text).catch(() => say(t("stats.copyError")));
  };
  const inFolder = (path: string) => placeOf(path)?.rel || path;
  const menuItem = (Icon: LucideIcon, label: string, run: () => void, hint = "") => (
    <Entry
      icon={Icon}
      label={label}
      hint={hint}
      onClick={() => {
        closeMenu(menu?.keys ?? false);
        run();
      }}
    />
  );
  if (!menu) return null;
  return (
    <Pop
      page
      at={menu}
      onClose={() => closeMenu(menu.keys)}
      className="td-ctx"
      label={baseName(menu.path) || t("todo.thisFolder")}
    >
      {menu.item && menuItem(CornerDownRight, t("todo.goToLine"), () => go(menu.item!), "Enter")}
      {menu.item &&
        isBox(menu.item) &&
        menuItem(
          menu.item.kind === "done" ? SquareDashed : SquareCheckBig,
          menu.item.kind === "done" ? t("todo.untick") : t("todo.tick"),
          () => void tick(menu.item!),
          "Space",
        )}
      {!menu.dir && !menu.item && menuItem(FolderOpen, t("git.group.openTip"), () => open(menu.path))}
      {menu.path &&
        menuItem(EyeOff, menu.dir ? t("todo.ignoreFolder") : t("todo.ignoreFile"), () => ignore(menu.path, menu.dir))}
      <hr />
      {menuItem(Copy, t("todo.copyPath"), () => copy(fullPath(menu.path)))}
      {placeOf(menu.path)?.rel && menuItem(Copy, t("todo.copyRelativePath"), () => copy(inFolder(menu.path)))}
    </Pop>
  );
}

/** Where the menu opens and what it's for, for a right click (or the menu key: under the chosen row) on a row; null
 *  for a row that has no menu. */
export function menuFor(
  e: { preventDefault(): void; stopPropagation(): void; clientX?: number; clientY?: number },
  r: Row,
  keys: boolean,
  listEl: RefObject<HTMLDivElement | null>,
): Menu | null {
  let path: string, dir: boolean, item: Item | undefined;
  if (r.t === "dir") {
    path = r.path;
    dir = true;
  } else if (r.t === "file") {
    path = r.path;
    dir = false;
  } else if (r.t === "item") {
    path = r.item.path;
    dir = false;
    item = r.item;
  } else return null;
  e.preventDefault();
  e.stopPropagation();
  let x = e.clientX ?? 0,
    y = e.clientY ?? 0;
  if (keys) {
    const b = listEl.current?.querySelector(".cs-row.sel")?.getBoundingClientRect();
    if (b) {
      x = b.left + 24;
      y = b.bottom;
    }
  }
  return {
    x,
    y,
    path,
    dir,
    item,
    keys,
  };
}
