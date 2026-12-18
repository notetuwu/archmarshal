// A file's or folder's row in the tree: its icon (Drive's; a folder full or empty) and name (or the field to rename it), whether it's kept from the
// model, changed a moment ago, being worked on by the harness, or changed in git. It's dragged to move it.
import type { CSSProperties, RefObject } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight, Folder, FolderOpen, Lock } from "lucide-react";
import type { TreeEntry } from "../../../shared/code";
import { dirName, fileKind } from "../files";
import { DRAG, setDragged } from "./drag-state";
import { inDrop } from "./helpers";
import { NameBox } from "./NameBox";
import { guides } from "./Rows";
import { unstick } from "./useSticky";
import type { Clip } from "./treeKeys";
import type { Tree } from "./useTree";
import type { FileTreeProps, GitMark, Row } from "./types";

export function EntryRow({
  r,
  root,
  tree,
  box,
  active,
  sel,
  setSel,
  naming,
  setNaming,
  rename,
  act,
  mark: markOf,
  freshDirs,
  liveDirs,
  live,
  locked,
  dragging,
  setDragging,
  stopDrag,
  clip,
  over,
  closeMenu,
  openMenu,
  onOpen,
  most,
}: {
  r: Extract<Row, { e: unknown }>;
  root: string;
  tree: Tree;
  box: RefObject<HTMLDivElement | null>;
  active: string | null;
  sel: string;
  setSel: (path: string) => void;
  naming: string;
  setNaming: (path: string) => void;
  rename: (e: TreeEntry, name: string) => void;
  act: (e: TreeEntry, pin: boolean) => void;
  mark: (e: TreeEntry) => GitMark | undefined;
  freshDirs: Map<string, number>;
  liveDirs: Set<string>;
  live: FileTreeProps["live"];
  locked: FileTreeProps["locked"];
  dragging: string;
  setDragging: (path: string) => void;
  stopDrag: () => void;
  clip: Clip | null;
  over: string | null;
  closeMenu: () => void;
  openMenu: (ev: React.MouseEvent, e: TreeEntry | null) => void;
  onOpen: FileTreeProps["onOpen"];
  /** How many open folders may stay at the top. */
  most: number;
}) {
  const { t } = useTranslation("code");
  const { expanded } = tree;
  const { e, depth } = r,
    open = e.dir && expanded.has(e.path),
    mark = markOf(e),
    kind = e.dir ? null : fileKind(e.name);
  const fresh = tree.recent[e.path] || (e.dir && !open ? freshDirs.get(e.path) : 0);
  const beating = live && (live.path === e.path || (e.dir && !open && liveDirs.has(e.path)));
  const Icon = e.dir ? (open ? FolderOpen : Folder) : kind!.Icon;
  // A folder with something inside is drawn full, an empty one hollow, as Drive draws them (what's loaded of it is newer
  // than what its parent's listing said).
  const loaded = e.dir ? tree.dirs[e.path]?.entries : undefined,
    full = e.dir && (loaded ? loaded.length > 0 : !!e.hasKids);
  return (
    <div
      data-path={e.path}
      data-home={e.dir ? e.path : dirName(e.path)}
      role="treeitem"
      draggable={naming !== e.path}
      onDragStart={(ev) => {
        setDragged({ root, path: e.path, dir: e.dir });
        ev.dataTransfer.setData(DRAG, e.path);
        ev.dataTransfer.effectAllowed = "copyMove";
        setDragging(e.path);
        closeMenu();
      }}
      onDragEnd={() => {
        setDragged(null);
        setDragging("");
        stopDrag();
      }}
      aria-expanded={e.dir ? !!open : undefined}
      aria-selected={e.path === active}
      className={`cs-row${open && depth < most ? " sticks" : ""}${e.path === active ? " on" : ""}${e.path === sel ? " sel" : ""}${e.ignored ? " ignored" : ""}${mark ? ` git-${mark}` : ""}${dragging === e.path ? " dragging" : ""}${clip?.cut && clip.path === e.path ? " cut" : ""}${over && e.path === over ? " drop" : inDrop(over, e.path)}`}
      title={e.path}
      style={{ "--depth": depth, "--held": Math.min(depth, most) } as CSSProperties}
      onClick={(ev) => {
        box.current?.focus({ preventScroll: true });
        // (Held at the top: a click goes to the folder's place in the list, one on its arrow closes it there.)
        if (unstick(ev.currentTarget) && !(ev.target as Element).closest(".cs-chev")) return setSel(e.path);
        act(e, false);
      }}
      onDoubleClick={() => {
        if (!e.dir) onOpen(e.path, { pin: true });
      }}
      onContextMenu={(ev) => openMenu(ev, e)}
    >
      {fresh ? <span key={fresh} className="cs-fresh" /> : null}
      {guides(depth)}
      {e.dir ? <ChevronRight className={`cs-chev${open ? " open" : ""}`} /> : <span className="cs-chev" />}
      <Icon className={`cs-ico${e.dir ? ` dir${full ? " full" : ""}` : kind!.tint ? ` t-${kind!.tint}` : ""}`} />
      {naming === e.path ? (
        <NameBox was={e.name} done={(name) => rename(e, name)} cancel={() => setNaming("")} />
      ) : (
        <span className="cs-label">{e.name}</span>
      )}
      {locked?.(e.path) && (
        <span className="cs-lock" title={t("fileTree.lockedTip")}>
          <Lock />
        </span>
      )}
      {beating && (
        <span className="cs-beat" title={live!.path === e.path ? live!.label : `${live!.path}\n${live!.label}`} />
      )}
      {mark && !e.dir && (
        <b
          className="cs-git"
          title={
            mark === "M"
              ? t("fileTree.git.modified")
              : mark === "A"
                ? t("fileTree.git.added")
                : t("fileTree.git.deleted")
          }
        >
          {mark}
        </b>
      )}
      {mark && e.dir && <span className="cs-git-dot" title={t("fileTree.git.folderChanged")} />}
    </div>
  );
}
