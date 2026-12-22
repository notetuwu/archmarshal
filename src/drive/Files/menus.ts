// The file list's right-click menus: the folder's own (view, sort, group, refresh, new) — under every thing's menu
// too — and the one on blank space (share, link for apps, properties, show in Explorer). A thing's own is itemMenu.ts.
import type { TFunction } from "i18next";
import {
  ArrowDown,
  ExternalLink,
  FilePlus,
  FolderPlus,
  Info,
  KeyRound,
  LayoutGrid,
  List,
  RefreshCw,
  Share2,
} from "lucide-react";
import type { DriveEntry, DriveGroupBy, DriveSortKey } from "../../../shared/drive";
import type { CtxItem } from "../../ContextMenu";
import { GUEST } from "../guest";
import { colName } from "./order";
import type { FileActions } from "./useFileActions";
import type { Selection } from "./useSelection";

/** What the menus read and do. */
export interface MenuDeps {
  t: TFunction<"drive">;
  /** The folder is somebody else's (context.ts). */
  theirs: boolean;
  relHere: string;
  here: string;
  grid: boolean;
  setGridKept: (v: boolean) => void;
  sortKeys: DriveSortKey[];
  sortBy: (by: DriveSortKey["by"], add: boolean) => void;
  group: DriveGroupBy;
  setGroupKept: (g: DriveGroupBy) => void;
  changed: () => void;
  can: { delete: boolean; rename: boolean; move: boolean; mkdir: boolean };
  byName: Map<string, DriveEntry>;
  selection: Selection;
  act: FileActions;
  setAskFolder: (v: boolean) => void;
  setManage: (m: { rel: string; name: string; dir: boolean }) => void;
  setAppLink: (a: { rel: string; name: string }) => void;
  setColouring: (rel: string) => void;
}

// (A link for apps to a folder: the owner's, or a guest's as them, AppLinkDialog.)
export const appLinkItem = (m: MenuDeps, r: string, name: string): CtxItem => ({
  id: "applink",
  icon: KeyRound,
  label: m.t("menu.appLink"),
  onPick: () => m.setAppLink({ rel: r, name }),
});

export function folderMenu(m: MenuDeps): CtxItem[] {
  const { t, grid, setGridKept, sortKeys, sortBy, group, setGroupKept, changed, can, setAskFolder } = m;
  const { newText } = m.act;
  return [
    {
      id: "view",
      icon: grid ? LayoutGrid : List,
      label: t("menu.view"),
      sub: [
        { id: "list", icon: List, label: t("menu.viewList"), tick: !grid, onPick: () => setGridKept(false) },
        { id: "grid", icon: LayoutGrid, label: t("menu.viewGrid"), tick: grid, onPick: () => setGridKept(true) },
      ],
    },
    {
      id: "sort",
      icon: ArrowDown,
      label: t("menu.sortBy"),
      sub: (["name", "date", "type", "size"] as const).map((by) => ({
        id: by,
        label: colName(t, by),
        tick: sortKeys[0]?.by === by,
        onPick: () => sortBy(by, false),
      })),
    },
    {
      id: "group",
      icon: List,
      label: t("menu.groupBy"),
      sub: (
        [
          ["none", t("menu.groupNone")],
          ["type", t("menu.groupType")],
          ["date", t("menu.groupDate")],
        ] as const
      ).map(([g, label]) => ({ id: g, label, tick: group === g, onPick: () => setGroupKept(g) })),
    },
    { id: "refresh", icon: RefreshCw, label: t("menu.refresh"), keys: "F5", onPick: changed },
    // (A guest makes folders where it's granted, and nothing else new: a text file is an upload, and that has its button.)
    ...(m.theirs
      ? can.mkdir
        ? ([
            { id: "sep", sep: true },
            { id: "newFolder", icon: FolderPlus, label: t("menu.newFolder"), onPick: () => setAskFolder(true) },
          ] as CtxItem[])
        : []
      : ([
          { id: "sep", sep: true },
          {
            id: "new",
            icon: FilePlus,
            label: t("menu.new"),
            sub: [
              { id: "folder", icon: FolderPlus, label: t("menu.newFolder"), onPick: () => setAskFolder(true) },
              { id: "text", icon: FilePlus, label: t("menu.newText"), onPick: () => void newText() },
            ],
          },
        ] as CtxItem[])),
  ];
}

export function bgMenu(m: MenuDeps): CtxItem[] {
  const { t, relHere, here, setManage } = m;
  const { reveal } = m.act;
  const { showFolderDetails } = m.selection;
  return m.theirs
    ? [
        ...folderMenu(m),
        { id: "sep3", sep: true },
        ...(GUEST ? [appLinkItem(m, relHere, here)] : []),
        { id: "props", icon: Info, label: t("menu.properties"), keys: "Alt+Enter", onPick: showFolderDetails },
      ]
    : [
        ...folderMenu(m),
        { id: "sep3", sep: true },
        {
          id: "share",
          icon: Share2,
          label: t("menu.share"),
          onPick: () => setManage({ rel: relHere, name: here, dir: true }),
        },
        appLinkItem(m, relHere, here),
        { id: "props", icon: Info, label: t("menu.properties"), keys: "Alt+Enter", onPick: showFolderDetails },
        { id: "reveal", icon: ExternalLink, label: t("menu.reveal"), onPick: reveal(relHere) },
      ];
}
