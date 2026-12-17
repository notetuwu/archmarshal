// The To-dos tab's keyboard: arrows through the rows, Enter goes there or folds, Space ticks a box, the menu key
// opens the right-click menu.
import type { KeyboardEvent, RefObject } from "react";
import { isBox } from "./todo-kinds";
import type { OpenMenu } from "./TodoRow";
import type { Item, Row } from "./todo-types";

export function todoKeys(
  e: KeyboardEvent,
  {
    list,
    sel,
    setSel,
    findEl,
    fold,
    go,
    tick,
    openMenu,
  }: {
    list: Row[];
    sel: string;
    setSel: (id: string) => void;
    findEl: RefObject<HTMLInputElement | null>;
    fold: (id: string, to?: boolean) => void;
    go: (i: Item) => void;
    tick: (i: Item) => Promise<void>;
    openMenu: OpenMenu;
  },
) {
  const at = list.findIndex((r) => r.id === sel),
    row = list[at];
  const to = (i: number) => {
    const r = list[Math.max(0, Math.min(list.length - 1, i))];
    if (r) setSel(r.id);
  };
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  switch (e.key) {
    case "ArrowDown":
      to(at + 1);
      break;
    case "ArrowUp":
      if (at <= 0) {
        findEl.current?.focus();
        setSel("");
      } else to(at - 1);
      break;
    case "Home":
      to(0);
      break;
    case "End":
      to(list.length - 1);
      break;
    case "PageDown":
      to(at + 12);
      break;
    case "PageUp":
      to(at - 12);
      break;
    case "ArrowRight":
      if (row && "open" in row) {
        if (row.open) to(at + 1);
        else fold(row.id, true);
      }
      break;
    case "ArrowLeft":
      if (row && "open" in row && row.open) fold(row.id, false);
      else if (row) {
        const depth = "depth" in row ? row.depth : 0;
        for (let i = at - 1; i >= 0; i--) {
          const r = list[i];
          if ("open" in r && (r.t === "sec" || ("depth" in r && r.depth < depth))) {
            setSel(r.id);
            break;
          }
        }
      }
      break;
    case "Enter":
      if (row?.t === "item") go(row.item);
      else if (row) fold(row.id);
      break;
    case " ":
      if (row?.t === "item") {
        if (isBox(row.item)) void tick(row.item);
        else go(row.item);
      } else if (row) fold(row.id);
      break;
    case "ContextMenu":
      if (row) openMenu(e, row, true);
      break;
    case "F10":
      if (e.shiftKey && row) openMenu(e, row, true);
      else return;
      break;
    default:
      return;
  }
  e.preventDefault();
}
