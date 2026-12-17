// The open files of code mode, as they're laid out: panes of tabs, tiled as deep as wanted. The layout is a tree: a
// node is a pane (a group of tabs with its own editor) or a split (its children side by side in a row, or one above
// the other in a column, each with its share of the room). A file is open in one pane at a time. Everything here is
// plain data and functions from one layout to the next; CodeSpace.tsx keeps it, EditorGroups.tsx draws it.
export type { Doc, Edge, Group, Node, Space, Split, Tab, Target } from "./types";
export { EMPTY, activeOf, focusedOf, groupOf, groupsOf, mapGroups, mapTabs, newId, pane, tabsOf } from "./tree";
export { activate, addTab, keepOnly, removeTab } from "./tabs";
export { canSplit, evenOut, moveTab, resize } from "./move";
export { fromKept, keptOf, type Kept } from "./kept";
