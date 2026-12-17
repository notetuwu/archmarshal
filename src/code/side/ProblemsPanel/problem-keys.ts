// The Problems tab's keyboard: arrows through the rows, Enter goes there or folds.
import type { KeyboardEvent, RefObject } from "react";
import type { Problem } from "../../lsp";
import type { Row } from "./problem-rows";

export function problemKeys(
  e: KeyboardEvent,
  {
    drawn,
    sel,
    setSel,
    findEl,
    fold,
    go,
  }: {
    drawn: Row[];
    sel: string;
    setSel: (id: string) => void;
    findEl: RefObject<HTMLInputElement | null>;
    fold: (id: string, to?: boolean) => void;
    go: (p: Problem) => void;
  },
) {
  const at = drawn.findIndex((r) => r.id === sel),
    row = drawn[at];
  const to = (i: number) => {
    const r = drawn[Math.max(0, Math.min(drawn.length - 1, i))];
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
      to(drawn.length - 1);
      break;
    case "PageDown":
      to(at + 12);
      break;
    case "PageUp":
      to(at - 12);
      break;
    case "ArrowRight":
      if (row?.t === "file") {
        if (row.open) to(at + 1);
        else fold(row.id, true);
      }
      break;
    case "ArrowLeft":
      if (row?.t === "file" && row.open) fold(row.id, false);
      else if (row?.t === "item")
        for (let i = at - 1; i >= 0; i--)
          if (drawn[i].t === "file") {
            setSel(drawn[i].id);
            break;
          }
      break;
    case "Enter":
    case " ":
      if (row?.t === "item") go(row.p);
      else if (row) fold(row.id);
      break;
    default:
      return;
  }
  e.preventDefault();
}
