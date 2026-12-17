// Drive's file list, as a file explorer (Files.tsx tells the whole of it). Its parts:
//   Files.tsx        — the frame: toolbar, list, the viewer or the sidebar beside it, the foot, menus and dialogs
//   FilesBar.tsx     — the toolbar          FileList.tsx, ColumnHead.tsx, EntryName.tsx — the things, as grid or table
//   FilesDialogs.tsx — its dialogs          menus.ts, itemMenu.ts — the right-click menus
//   useListing.ts    — what it reads        useSelection.ts — what's selected, and the sidebar's folder panel
//   useFileActions.ts — open, rename, delete, move…    rows.ts — a row's drag, clicks and menu
//   useListKeys.ts   — its keys             useViewPrefs.ts, prefs.ts, order.ts — how it's shown, sorted and grouped
export { Files } from "./Files";
