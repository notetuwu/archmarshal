// The To-dos tab's kinds (each with its mark and its texts) and its few constants.
import {
  Bandage,
  Bug,
  CircleDashed,
  CircleX,
  Flag,
  Hammer,
  Info,
  SquareCheckBig,
  SquareDashed,
  StickyNote,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import type { Item, Kind } from "./todo-types";

/** The kinds, in the order they're listed: the problems first. `open`: it counts as something still to do. `name`,
 *  `group` (its heading when grouped by kind) and `count` (a plural) are keys of the codeTools texts. */
export const KINDS: {
  id: Kind;
  name: string;
  group: string;
  count: string;
  Icon: LucideIcon;
  problem?: boolean;
  open?: boolean;
}[] = [
  {
    id: "error",
    name: "todo.kind.error",
    group: "todo.group.error",
    count: "todo.count.error",
    Icon: CircleX,
    problem: true,
  },
  {
    id: "warning",
    name: "todo.kind.warning",
    group: "todo.group.warning",
    count: "todo.count.warning",
    Icon: TriangleAlert,
    problem: true,
  },
  { id: "info", name: "todo.kind.info", group: "todo.group.info", count: "todo.count.info", Icon: Info, problem: true },
  {
    id: "fixme",
    name: "todo.kind.fixme",
    group: "todo.group.fixme",
    count: "todo.count.fixme",
    Icon: Hammer,
    open: true,
  },
  { id: "bug", name: "todo.kind.bug", group: "todo.group.bug", count: "todo.count.bug", Icon: Bug, open: true },
  {
    id: "todo",
    name: "todo.kind.todo",
    group: "todo.group.todo",
    count: "todo.count.todo",
    Icon: CircleDashed,
    open: true,
  },
  { id: "hack", name: "todo.kind.hack", group: "todo.group.hack", count: "todo.count.hack", Icon: Bandage, open: true },
  { id: "xxx", name: "todo.kind.xxx", group: "todo.group.xxx", count: "todo.count.xxx", Icon: Flag, open: true },
  {
    id: "open",
    name: "todo.kind.open",
    group: "todo.group.open",
    count: "todo.count.open",
    Icon: SquareDashed,
    open: true,
  },
  { id: "note", name: "todo.kind.note", group: "todo.group.note", count: "todo.count.note", Icon: StickyNote },
  { id: "done", name: "todo.kind.done", group: "todo.group.done", count: "todo.count.done", Icon: SquareCheckBig },
];
export const KIND = Object.fromEntries(KINDS.map((k) => [k.id, k])) as Record<Kind, (typeof KINDS)[number]>;
/** More rows than this aren't drawn (the field narrows them down). */
export const MAX_ROWS = 1500;
/** The plural key for "3 items" (a key of the codeTools texts). */
export const ITEMS = "todo.items";
/** The main folder's place in the tree when the view has several folders (no file's name starts like this). */
export const MAIN = "\u0001";
/** Whether a to-do is a box ("[ ]" or "[x]"), which can be ticked. */
export const isBox = (i: Item) => i.kind === "open" || i.kind === "done";
