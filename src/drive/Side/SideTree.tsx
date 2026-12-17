// The rows of Drive's left bar: a drive, and a folder in the tree under it or pinned; a folder's subfolders load
// when it's opened (useKids). Rows are the project file tree's (a chevron, an icon, the name).
import { ChevronDown, ChevronRight, Folder, FolderOpen, HardDrive, Pin } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DriveEntry, DriveInfo } from "../../../shared/drive";
import { get, q } from "../api";
import { useDrive } from "../context";
import { FileGlyph } from "../FileGlyph";
import { GUEST } from "../guest";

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

export function TreeRow({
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

export function DriveRow({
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
