// The right-click menus: the browser's own never shows. A part of the page that has something to do for what's under
// the pointer opens a menu of its own; anywhere else the general one opens (general.ts: what can be done with the
// text, the link or the picture there). Each ends with Refresh and Inspect (PageItems.tsx).
//
//   Pop.tsx        the box: where the pointer is, inside the window, over any dialog, closed by a click elsewhere
//   Item.tsx       one entry
//   CtxMenu.tsx    a menu from a list of entries, which may have submenus (Drive)
//   general.ts     the general menu; `openMenu(event, entries)` for a row's own (its onContextMenu)
//   store.ts       the one that's open; Host.tsx draws it
//   native.ts      the installed app's window: right-clicks in an app's page, which this page can't see
import "./menu.css";

export { Pop, under, type Place } from "./Pop";
export { Item } from "./Item";
export { PageItems } from "./PageItems";
export { CtxMenu, type CtxItem } from "./CtxMenu";
export { openMenu } from "./general";
export type { Entry } from "./store";
export { MenuHost } from "./Host";
