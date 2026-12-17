// Drive's left bar: the drives as a tree (a folder's subfolders load when it's opened), then the pinned folders, and
// at the foot "Add a drive…". Rows are the project file tree's (a chevron, an icon, the name); the folder on screen
// is .on. A drive's right click has its colour (a free one, picked in a small window), renaming and removing; a
// pinned folder's has unpinning. A guest (guest.ts) sees what's shared with them as the drives, no pins and no menus,
// Archmarshal's mark at the top and their address with Sign out at the foot.
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Folder,
  FolderOpen,
  HardDrive,
  LogOut,
  Palette,
  Pencil,
  Pin,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DriveEntry, DriveInfo, DrivePin } from "../../shared/drive";
import { del, get, q, send } from "./api";
import { ColourDialog } from "./ColourDialog";
import { CtxMenu, type CtxItem } from "./CtxMenu";
import { useDrive } from "./DriveView";
import { NameDialog } from "./NameDialog";
import { Avatar } from "../Avatar";
import { Mark } from "../Mark";
import { FileGlyph } from "./FileGlyph";
import { GUEST, guest } from "./guest";

/** A folder's subfolders, loaded when first opened and read again when files changed. */
function useKids(drive: string, rel: string, open: boolean) {
  const { version } = useDrive();
  const [kids, setKids] = useState<DriveEntry[] | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    get<{ children: DriveEntry[] }>(`/children${q(drive)}&dir=${encodeURIComponent(rel)}`).then(
      (r) => {
        if (live) setKids(r.children);
      },
      () => {
        if (live) setKids([]);
      },
    );
    return () => {
      live = false;
    };
  }, [open, drive, rel, version]);
  return kids;
}

function TreeRow({
  drive,
  rel,
  name,
  depth,
  onPin,
  onMenu,
}: {
  drive: string;
  rel: string;
  name: string;
  depth: number;
  onPin?: (rel: string) => void;
  onMenu?: (e: React.MouseEvent) => void;
}) {
  const { t } = useTranslation("drive");
  const { sel, go } = useDrive();
  const [open, setOpen] = useState(false);
  const kids = useKids(drive, rel, open);
  const on = sel.drive === drive && sel.rel === rel;
  return (
    <>
      <div
        className={`dv-tree-row${on ? " on" : ""}`}
        style={{ paddingLeft: 6 + depth * 14 }}
        title={rel || name}
        onClick={() => go({ drive, rel })}
        onContextMenu={onMenu}
      >
        <button
          type="button"
          className="dv-chev"
          title={open ? t("side.closeTip") : t("side.openTip")}
          aria-expanded={open}
          onClick={(e) => {
            e.stopPropagation();
            setOpen((o) => !o);
          }}
        >
          {open && kids && !kids.length ? <span className="dv-chev-dot" /> : open ? <ChevronDown /> : <ChevronRight />}
        </button>
        {on ? <FolderOpen className="dv-tree-ic dv-t-folder" /> : <Folder className="dv-tree-ic dv-t-folder" />}
        <span className="dv-tree-name">{name}</span>
        {onPin && (
          <button
            type="button"
            className="dv-tree-act"
            title={t("side.pinTip")}
            onClick={(e) => {
              e.stopPropagation();
              onPin(rel);
            }}
          >
            <Pin />
          </button>
        )}
      </div>
      {open &&
        (kids || []).map((k) => (
          <TreeRow
            key={k.name}
            drive={drive}
            rel={rel ? `${rel}/${k.name}` : k.name}
            name={k.name}
            depth={depth + 1}
            onPin={onPin}
          />
        ))}
    </>
  );
}

function DriveRow({
  d,
  onMenu,
  onPin,
}: {
  d: DriveInfo;
  onMenu?: (e: React.MouseEvent) => void;
  onPin?: (rel: string) => void;
}) {
  const { t } = useTranslation("drive");
  const { sel, go } = useDrive();
  const [open, setOpen] = useState(false);
  const kids = useKids(d.id, "", open);
  return (
    <>
      <div
        className={`dv-tree-row dv-drive${sel.drive === d.id && !sel.rel ? " on" : ""}`}
        title={d.path}
        onClick={() => go({ drive: d.id, rel: "" })}
        onContextMenu={onMenu}
      >
        <button
          type="button"
          className="dv-chev"
          title={open ? t("side.closeTip") : t("side.openTip")}
          aria-expanded={open}
          onClick={(e) => {
            e.stopPropagation();
            setOpen((o) => !o);
          }}
        >
          {open ? <ChevronDown /> : <ChevronRight />}
        </button>
        {GUEST ? (
          <FileGlyph name={d.name} kind="" dir={!/\.[^.]+$/.test(d.name)} full size={16} />
        ) : (
          <HardDrive className="dv-tree-ic" style={{ color: d.color }} />
        )}
        <span className="dv-tree-name">{d.name}</span>
      </div>
      {open &&
        (kids || []).map((k) => (
          <TreeRow key={k.name} drive={d.id} rel={k.name} name={k.name} depth={1} onPin={onPin} />
        ))}
    </>
  );
}

export function Side() {
  const { t } = useTranslation("drive");
  const { state, go, openSettings, toast, refresh, changed } = useDrive();
  const [ctx, setCtx] = useState<{ x: number; y: number; items: CtxItem[] } | null>(null);
  const [renaming, setRenaming] = useState<DriveInfo | null>(null);
  const [colouring, setColouring] = useState<DriveInfo | null>(null);
  const fail = (e: unknown) => toast((e as Error).message, true);
  const pin = useCallback(
    (drive: string, rel: string) => {
      send("/pin", { drive, rel }).then(() => {
        refresh();
        toast(t("side.pinnedDone"));
      }, fail);
    },
    [refresh, toast, t],
  ); // eslint-disable-line react-hooks/exhaustive-deps
  const reveal = (drive: string, path: string) => () => void send(`/reveal${q(drive)}`, { path }).catch(fail);
  const menuAt = (e: React.MouseEvent, items: CtxItem[]) => {
    e.preventDefault();
    e.stopPropagation();
    setCtx({ x: e.clientX, y: e.clientY, items });
  };

  const driveMenu = (d: DriveInfo): CtxItem[] => [
    { id: "open", icon: FolderOpen, label: t("menu.open"), onPick: () => go({ drive: d.id, rel: "" }) },
    { id: "pin", icon: Pin, label: t("side.pinTip"), onPick: () => pin(d.id, "") },
    { id: "reveal", icon: ExternalLink, label: t("menu.reveal"), onPick: reveal(d.id, "") },
    { id: "sep1", sep: true },
    { id: "colour", icon: Palette, label: t("side.colour"), onPick: () => setColouring(d) },
    { id: "rename", icon: Pencil, label: t("menu.rename"), keys: "F2", onPick: () => setRenaming(d) },
    { id: "sep2", sep: true },
    {
      id: "remove",
      icon: Trash2,
      label: t("side.removeDrive"),
      onPick: () =>
        void del(`/drives?id=${encodeURIComponent(d.id)}`).then(() => {
          refresh();
          toast(t("side.removed"));
        }, fail),
    },
  ];
  const pinMenu = (p: DrivePin): CtxItem[] => [
    { id: "open", icon: FolderOpen, label: t("menu.open"), onPick: () => go({ drive: p.drive, rel: p.rel }) },
    { id: "reveal", icon: ExternalLink, label: t("menu.reveal"), onPick: reveal(p.drive, p.rel) },
    { id: "sep", sep: true },
    {
      id: "unpin",
      icon: X,
      label: t("side.unpinTip"),
      onPick: () => void send(`/unpin?id=${encodeURIComponent(p.id)}`).then(refresh, fail),
    },
  ];

  if (GUEST)
    return (
      <div className="dv-side">
        <div className="dv-guest-brand">
          <Mark />
          <b>Archmarshal</b>
        </div>
        <div className="menu-head">{t("guest.shared")}</div>
        {state.drives.map((d) => (
          <DriveRow key={d.id} d={d} />
        ))}
        <span className="fill" />
        <div className="dv-guest-me">
          <Avatar name={guest.email} />
          <span title={guest.email}>{guest.email}</span>
          <button type="button" className="icon-btn" title={t("guest.signOut")} onClick={guest.signOut}>
            <LogOut />
          </button>
        </div>
      </div>
    );
  return (
    <div className="dv-side">
      <div className="menu-head">{t("side.drives")}</div>
      {state.drives.map((d) => (
        <DriveRow key={d.id} d={d} onMenu={(e) => menuAt(e, driveMenu(d))} onPin={(rel) => pin(d.id, rel)} />
      ))}
      <div className="menu-head">{t("side.pinned")}</div>
      {state.pinned.map((p) => (
        <TreeRow key={p.id} drive={p.drive} rel={p.rel} name={p.name} depth={0} onMenu={(e) => menuAt(e, pinMenu(p))} />
      ))}
      {!state.pinned.length && <p className="muted small dv-side-note">{t("side.noPins")}</p>}
      <span className="fill" />
      <button type="button" className="app-place" onClick={openSettings}>
        <Plus />
        <span>{t("addDrive")}</span>
      </button>
      {ctx && <CtxMenu x={ctx.x} y={ctx.y} items={ctx.items} onClose={() => setCtx(null)} />}
      {renaming && (
        <NameDialog
          title={t("side.renameDrive")}
          label={t("dialog.name")}
          initial={renaming.name}
          submit={t("dialog.rename")}
          onClose={() => setRenaming(null)}
          onDone={(n) =>
            send("/drives/rename", { id: renaming.id, name: n }).then(() => {
              refresh();
              changed();
              toast(t("side.renamed"));
            }, fail)
          }
        />
      )}
      {colouring && (
        <ColourDialog
          title={t("dialog.colourDrive")}
          initial={colouring.color}
          onClose={() => setColouring(null)}
          onDone={(c) => send("/drives/color", { id: colouring.id, color: c || colouring.color }).then(refresh, fail)}
        />
      )}
    </div>
  );
}
