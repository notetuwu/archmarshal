// A thing's right-click menu in the file list (or the selection's, when it's one of several selected): what can be
// done to it first, then the folder's own (menus.ts). A guest's has what their share allows; Properties selects the
// thing and scrolls the sidebar to its file details — there is no dialog any more.
import { AppWindow, Download, ExternalLink, FolderOpen, Info, Palette, Pencil, Share2, Trash2 } from "lucide-react";
import type { DriveEntry } from "../../../shared/drive";
import type { CtxItem } from "../../ContextMenu";
import { GUEST } from "../guest";
import { appLinkItem, folderMenu, type MenuDeps } from "./menus";

export function itemMenu(m: MenuDeps, e: DriveEntry): CtxItem[] {
  const { t, can, byName, setManage, setColouring } = m;
  const { selected, properties } = m.selection;
  const { rel, openEntry, download, startRename, doDelete, reveal } = m.act;
  const many = selected.has(e.name) && selected.size > 1,
    names = many ? [...selected] : [e.name];
  const files = names.map((n) => byName.get(n)).filter((x): x is DriveEntry => !!x && !x.dir);
  const props: CtxItem = {
    id: "props",
    icon: Info,
    label: t("menu.properties"),
    keys: "Alt+Enter",
    onPick: () => properties(e.name),
  };
  if (m.theirs)
    return [
      {
        id: "open",
        icon: e.dir ? FolderOpen : AppWindow,
        label: t("menu.open"),
        keys: "Enter",
        onPick: () => openEntry(e),
      },
      ...(files.length
        ? [
            {
              id: "download",
              icon: Download,
              label: files.length > 1 ? t("menu.downloadMany", { count: files.length }) : t("menu.download"),
              onPick: () => files.forEach(download),
            },
          ]
        : []),
      ...(GUEST && e.dir && !many ? [appLinkItem(m, rel(e.name), e.name)] : []),
      ...(can.rename || can.delete ? ([{ id: "sep1", sep: true }] as CtxItem[]) : []),
      ...(can.rename && !many
        ? [{ id: "rename", icon: Pencil, label: t("menu.rename"), keys: "F2", onPick: () => startRename(e.name) }]
        : []),
      ...(can.delete
        ? [
            {
              id: "delete",
              icon: Trash2,
              label: many ? t("menu.deleteMany", { count: names.length }) : t("menu.delete"),
              keys: "Del",
              onPick: () => void doDelete(names),
            },
          ]
        : []),
      ...(many ? [] : [props]),
      { id: "sep2", sep: true },
      ...folderMenu(m),
    ];
  return [
    {
      id: "open",
      icon: e.dir ? FolderOpen : AppWindow,
      label: t("menu.open"),
      keys: "Enter",
      onPick: () => openEntry(e),
    },
    ...(files.length
      ? [
          {
            id: "download",
            icon: Download,
            label: files.length > 1 ? t("menu.downloadMany", { count: files.length }) : t("menu.download"),
            onPick: () => files.forEach(download),
          },
        ]
      : []),
    { id: "reveal", icon: ExternalLink, label: t("menu.reveal"), onPick: reveal(rel(e.name)) },
    ...(!many
      ? [
          {
            id: "share",
            icon: Share2,
            label: t("menu.share"),
            onPick: () => setManage({ rel: rel(e.name), name: e.name, dir: e.dir }),
          },
        ]
      : []),
    ...(e.dir && !many ? [appLinkItem(m, rel(e.name), e.name)] : []),
    ...(e.dir && !many
      ? [{ id: "colour", icon: Palette, label: t("menu.colour"), onPick: () => setColouring(rel(e.name)) }]
      : []),
    { id: "sep1", sep: true },
    ...(many
      ? []
      : [{ id: "rename", icon: Pencil, label: t("menu.rename"), keys: "F2", onPick: () => startRename(e.name) }]),
    {
      id: "delete",
      icon: Trash2,
      label: many ? t("menu.deleteMany", { count: names.length }) : t("menu.delete"),
      keys: "Del",
      onPick: () => void doDelete(names),
    },
    // (Properties selects the thing and scrolls the sidebar to its file details — there is no dialog any more.)
    ...(many ? [] : [props]),
    { id: "sep2", sep: true },
    ...folderMenu(m),
  ];
}
