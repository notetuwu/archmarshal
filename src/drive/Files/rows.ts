// A row's (or a grid cell's) events in the file list: dragging the selected things onto a folder moves them (the card
// they're seen as is dragCard.ts; they stay faint meanwhile, and until they're gone from the list), the click selects,
// the double click opens, and the right click selects and opens the thing's menu.
import { useEffect, useRef, useState } from "react";
import type { DriveEntry } from "../../../shared/drive";
import type { CtxItem } from "../../ContextMenu";
import { dragCard, type DragCard } from "../dragCard";
import type { useDragSelect } from "../dragSelect";
import type { FileActions } from "./useFileActions";
import type { Selection } from "./useSelection";

/** What's being dragged and where it would drop, kept from the list's entries on (a new listing clears it). */
export function useRowDrag(entries: DriveEntry[] | null) {
  const [dropOn, setDropOn] = useState<string | null>(null);
  // What's being dragged (faint in the list meanwhile, and until it's gone from there), and the card it's seen as.
  const [dragged, setDragged] = useState<Set<string>>(new Set());
  const card = useRef<DragCard | null>(null),
    dropped = useRef(false);
  useEffect(() => {
    setDragged(new Set());
  }, [entries]);
  return { dropOn, setDropOn, dragged, setDragged, card, dropped };
}

/** The props a row or cell spreads: `canMove` (a guest's may not), `menuOf` the thing's right-click menu. */
export function rowEventsOf(
  rows: ReturnType<typeof useRowDrag>,
  selection: Selection,
  act: FileActions,
  drag: ReturnType<typeof useDragSelect>,
  canMove: boolean,
  menuOf: (e: DriveEntry) => CtxItem[],
  setCtx: (c: { x: number; y: number; items: CtxItem[] }) => void,
) {
  const { setDropOn, dragged, setDragged, card, dropped } = rows;
  const { selected, clickRow } = selection;
  const { renaming, doMove, rel, openEntry } = act;
  const takes = (e: DriveEntry) => (ev: React.DragEvent) => {
    if (e.dir && !dragged.has(e.name) && ev.dataTransfer.types.includes("text/drive-entry")) {
      ev.preventDefault();
      setDropOn(e.name);
      card.current?.over(true);
    }
  };
  const rowEvents = (e: DriveEntry) => ({
    draggable: canMove && renaming !== e.name,
    "data-name": e.name,
    onDragStart: (ev: React.DragEvent<HTMLElement>) => {
      if (drag.pressed.current) return ev.preventDefault();
      const names = selected.has(e.name) && selected.size > 1 ? [...selected] : [e.name],
        going = new Set(names);
      ev.dataTransfer.setData("text/drive-entry", JSON.stringify(names));
      ev.dataTransfer.effectAllowed = "move";
      dropped.current = false;
      card.current = dragCard(
        ev.nativeEvent,
        ev.currentTarget,
        [...(drag.list.current?.querySelectorAll<HTMLElement>("[data-name]") || [])].filter((x) =>
          going.has(x.dataset.name!),
        ),
        e.name,
        names.length,
      );
      setTimeout(() => setDragged(going), 0); // (not within the dragstart: dragCard.ts)
    },
    // (On the way in as well: a drop just as the pointer gets to another part of the row counts too.)
    onDragEnter: takes(e),
    onDragOver: takes(e),
    onDragLeave: (ev: React.DragEvent<HTMLElement>) => {
      if (ev.currentTarget.contains(ev.relatedTarget as Node | null)) return;
      if (e.dir) card.current?.over(false);
      setDropOn((d) => (d === e.name ? null : d));
    },
    onDrop: (ev: React.DragEvent<HTMLElement>) => {
      setDropOn(null);
      if (!e.dir || !canMove || dragged.has(e.name)) return;
      let names: string[] = [];
      try {
        names = JSON.parse(ev.dataTransfer.getData("text/drive-entry") || "[]");
      } catch {
        /* not ours */
      }
      if (names.length) {
        ev.preventDefault();
        ev.stopPropagation();
        dropped.current = true;
        card.current?.into(ev.currentTarget);
        void doMove(names, rel(e.name));
      }
    },
    onDragEnd: () => {
      setDropOn(null);
      card.current = null;
      if (!dropped.current) setTimeout(() => setDragged(new Set()), 0);
    },
    onClick: (ev: React.MouseEvent) => clickRow(ev, e.name),
    onDoubleClick: () => openEntry(e),
    onContextMenu: (ev: React.MouseEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      clickRow(ev, e.name, true);
      setCtx({ x: ev.clientX, y: ev.clientY, items: menuOf(e) });
    },
  });
  return rowEvents;
}
export type RowEvents = ReturnType<typeof rowEventsOf>;
