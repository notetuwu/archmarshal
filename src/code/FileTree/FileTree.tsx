// The folder's files as a tree, in code mode's side bar: folders open one at a time as they're clicked (each asked for
// when first opened), the keyboard walks it, a right-click or the buttons above it make, rename and delete, and it
// keeps up with the disk (what just changed lights up for a moment; the file being worked on has a beating dot). The
// folders you're inside stay at the top as it scrolls (useSticky.ts). Files are found by name in FoundFiles.tsx.
// A file or folder is dragged onto a folder (or onto the empty part of the tree: the top folder) to move it there;
// with Ctrl held it's copied. Files dragged in from the computer's file manager are copied in. Ctrl+X, Ctrl+C and
// Ctrl+V do the same from the keyboard. A name that's taken is asked about (replace, or keep both), and what was
// done can be undone from the toast. Copying, replacing and bringing files in go through server/code/move/.
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TreeEntry } from "../../../shared/code";
import { EntryRow } from "./EntryRow";
import { homeOf, markOf } from "./helpers";
import { MoveNotesView } from "./MoveNotesView";
import { MakeRow, NoteRow, TopNotes } from "./Rows";
import { treeKeys, type Clip } from "./treeKeys";
import { TreeHead } from "./TreeHead";
import { TreeMenu, useTreeMenu } from "./TreeMenu";
import { TreeRows } from "./TreeRows";
import { useBringIn } from "./useBringIn";
import { useEntryEdits } from "./useEntryEdits";
import { useMoveNotes } from "./useMoveNotes";
import { usePlace } from "./usePlace";
import { useShowActive } from "./useShowActive";
import { useSticky } from "./useSticky";
import { useTreeDrag } from "./useTreeDrag";
import { useTreeRows } from "./useTreeRows";
import type { FileTreeProps, Hands, Making } from "./types";

export function FileTree({
  root,
  tree,
  active,
  live,
  git,
  gitDirs,
  onOpen,
  onRenamed,
  onDeleted,
  onError,
  locked,
}: FileTreeProps) {
  const { t } = useTranslation("code");
  const box = useRef<HTMLDivElement>(null);
  /** The row the keyboard is on. */
  const [sel, setSel] = useState("");
  const [naming, setNaming] = useState("");
  const [making, setMaking] = useState<Making | null>(null);
  const [menu, setMenu] = useTreeMenu();
  // (What's told after a wait, like an Undo long after its move, goes to the code view's newest handlers: older ones know older tabs.)
  const hands = useRef<Hands>({ onRenamed, onDeleted, onError });
  hands.current = { onRenamed, onDeleted, onError };
  const { rows, entries, freshDirs, liveDirs } = useTreeRows(tree, making, live);
  const most = useSticky(box, rows);
  const mark = (e: TreeEntry) => markOf(e, git, gitDirs);
  useShowActive({ tree, box, rows, active, live, setSel });
  const { startMaking, make, rename, remove, act } = useEntryEdits({
    root,
    tree,
    box,
    hands,
    making,
    setMaking,
    setNaming,
    setSel,
    onOpen,
    onError,
  });

  // ---- Moving and copying: by dragging, or with cut, copy and paste ----
  /** Cut or copied with the keyboard or the menu, waiting to be pasted. */
  const [clip, setClip] = useState<Clip | null>(null);
  const notes = useMoveNotes(hands, tree);
  useEffect(() => {
    setClip(null);
    notes.setAsk(null);
  }, [root]); // eslint-disable-line react-hooks/exhaustive-deps
  const place = usePlace({ root, tree, hands, notes, setSel });
  const bringIn = useBringIn({ root, tree, hands, notes, setSel });
  const paste = (near: TreeEntry | null | undefined) => {
    const c = clip;
    if (!c) return;
    if (c.cut) setClip(null);
    place(c, homeOf(near), !c.cut);
  };
  const { over, dragging, setDragging, stopDrag, dragOver, drop } = useTreeDrag({
    root,
    tree,
    box,
    hands,
    place,
    bringIn,
  });
  const keys = treeKeys({
    box,
    tree,
    entries,
    sel,
    setSel,
    naming,
    setNaming,
    making,
    clip,
    setClip,
    paste,
    act,
    remove,
  });
  const openMenu = (ev: React.MouseEvent, e: TreeEntry | null) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (e) setSel(e.path);
    setMenu({
      x: Math.min(ev.clientX, window.innerWidth - 224),
      y: Math.min(ev.clientY, window.innerHeight - (e ? 340 : clip ? 140 : 110)),
      e,
    });
  };
  const selEntry = entries.find((e) => e.path === sel);

  return (
    <>
      <TreeHead tree={tree} selEntry={selEntry} startMaking={startMaking} />
      <div
        className={`cs-tree${over === "" ? " drop" : ""}`}
        ref={box}
        tabIndex={0}
        role="tree"
        aria-label={t("fileTree.title")}
        onKeyDown={keys}
        onContextMenu={(e) => openMenu(e, null)}
        onDragOver={dragOver}
        onDrop={drop}
        onDragLeave={(ev) => {
          if (!box.current?.contains(ev.relatedTarget as Node | null)) stopDrag();
        }}
      >
        <TopNotes tree={tree} making={making} />
        <TreeRows
          rows={rows}
          draw={(r) =>
            "make" in r ? (
              <MakeRow key={`new:${r.dir}`} r={r} over={over} onName={make} onCancel={() => setMaking(null)} />
            ) : "note" in r ? (
              <NoteRow key={`note:${r.note}:${r.dir}`} r={r} over={over} />
            ) : (
              <EntryRow
                key={r.e.path}
                r={r}
                root={root}
                tree={tree}
                box={box}
                active={active}
                sel={sel}
                setSel={setSel}
                naming={naming}
                setNaming={setNaming}
                rename={rename}
                act={act}
                mark={mark}
                freshDirs={freshDirs}
                liveDirs={liveDirs}
                live={live}
                locked={locked}
                dragging={dragging}
                setDragging={setDragging}
                stopDrag={stopDrag}
                clip={clip}
                over={over}
                closeMenu={() => setMenu(null)}
                openMenu={openMenu}
                onOpen={onOpen}
                most={most}
              />
            )
          }
        />
      </div>
      {menu && (
        <TreeMenu
          root={root}
          tree={tree}
          box={box}
          menu={menu}
          setMenu={setMenu}
          clip={clip}
          setClip={setClip}
          paste={paste}
          mark={mark}
          startMaking={startMaking}
          setNaming={setNaming}
          remove={remove}
          onOpen={onOpen}
          onError={onError}
        />
      )}
      <MoveNotesView notes={notes} box={box} />
    </>
  );
}
