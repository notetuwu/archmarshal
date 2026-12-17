// The Search tab's keyboard in the list: arrows and pages through the rows, left and right fold a file, Enter opens
// a match, Escape goes back to the field; Ctrl+Shift+1 replaces the result the keyboard is on.
import type { KeyboardEvent, RefObject } from "react";
import type { Match } from "../search-core";
import type { Group, Row } from "./search-shared";

export function searchKeys(
  e: KeyboardEvent,
  {
    rows,
    at,
    to,
    folded,
    go,
    fold,
    pick,
    replace,
    listEl,
    queryEl,
  }: {
    rows: Row[];
    at: number;
    to: string;
    folded: ReadonlySet<string>;
    go: (i: number) => void;
    fold: (key: string, shut?: boolean) => void;
    pick: (r: Row) => void;
    replace: (what: { g: Group; matches: Match[] }[]) => Promise<void>;
    listEl: RefObject<HTMLDivElement | null>;
    queryEl: RefObject<HTMLInputElement | null>;
  },
) {
  const r = rows[at];
  if (!r) {
    if (/^(Arrow|Page|Home|End)/.test(e.key)) {
      e.preventDefault();
      go(e.key === "End" ? rows.length - 1 : 0);
    }
    return;
  }
  // Ctrl+Shift+1, as in VS Code: replace the result the keyboard is on (on a file's row: all of that file's).
  if (to && e.ctrlKey && e.shiftKey && e.code === "Digit1") {
    e.preventDefault();
    replace([{ g: r.g, matches: r.m ? [r.m] : r.g.matches }]);
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const page = Math.max(1, Math.floor((listEl.current?.clientHeight || 240) / 24) - 1);
  switch (e.key) {
    case "ArrowDown":
      go(at + 1);
      break;
    case "ArrowUp":
      if (at === 0) queryEl.current?.focus();
      else go(at - 1);
      break;
    case "PageDown":
      go(at + page);
      break;
    case "PageUp":
      go(at - page);
      break;
    case "Home":
      go(0);
      break;
    case "End":
      go(rows.length - 1);
      break;
    case "ArrowLeft":
      if (r.m) go(rows.findIndex((x) => x.g === r.g));
      else fold(r.g.key, true);
      break;
    case "ArrowRight":
      if (!r.m && folded.has(r.g.key)) fold(r.g.key, false);
      else go(at + 1);
      break;
    case "Enter":
    case " ":
      pick(r);
      break;
    case "Escape":
      queryEl.current?.focus();
      break;
    default:
      return;
  }
  e.preventDefault();
}
