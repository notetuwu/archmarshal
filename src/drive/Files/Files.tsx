// The folder's contents, as a file explorer: a toolbar (back, forward, up, the path, search, view, new folder,
// upload), the files as a list with columns or as a grid of previews, and a line at the foot (how many, what's
// selected, how it's sorted). Columns sort by a click on their head (again turns it round; Ctrl+click adds one more)
// and are dragged wider at their left edge. Selecting is Windows' (click, Ctrl+click, Shift+click, Ctrl+A, and a box
// drawn over the things, dragSelect.ts). A single
// click shows what the thing is in the sidebar beside the list (Details.tsx: its preview, description, access and
// facts, and its activity); the double click opens it. The right click has what can be done to the thing first, then
// the folder's own (view, sort, group, refresh, new); its Properties item selects the thing and scrolls the sidebar
// to its file details. A file opens in the viewer, beside the list or in a window; dragging rows onto a folder moves
// them (dragCard.ts draws what's seen of it). A guest (guest.ts) has the same list, sidebar and viewer, without what changes the folder (upload only where
// their share allows it).
import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useDrive } from "../context";
import { CtxMenu, type CtxItem } from "../CtxMenu";
import { Details, type DetailsInfo } from "../Details";
import { useDragSelect } from "../dragSelect";
import { GUEST } from "../guest";
import { Viewer, type ViewItem } from "../Viewer";
import { FileList } from "./FileList";
import { FilesBar } from "./FilesBar";
import { FilesDialogs, useFileDialogs } from "./FilesDialogs";
import { itemMenu } from "./itemMenu";
import { bgMenu, type MenuDeps } from "./menus";
import { groupEntries, sortEntries } from "./order";
import { dragWidth } from "./prefs";
import { rowEventsOf, useRowDrag } from "./rows";
import { useFileActions } from "./useFileActions";
import { useListing } from "./useListing";
import { useListKeys } from "./useListKeys";
import { useSelection } from "./useSelection";
import { useViewPrefs } from "./useViewPrefs";

export function Files() {
  const { t } = useTranslation("drive");
  const { state, sel, changed, version } = useDrive();
  const [find, setFind] = useState("");
  const { entries, guestMay, colours, setColours } = useListing(find);
  // What may be changed in the folder on screen: everything for the owner; for a guest, what the share grants there.
  const can = GUEST
    ? { delete: !!guestMay?.delete, rename: !!guestMay?.rename, move: !!guestMay?.move, mkdir: !!guestMay?.mkdir }
    : { delete: true, rename: true, move: true, mkdir: true };
  const view = useViewPrefs();
  const { grid, beside, paneW } = view;
  const [preview, setPreview] = useState<{ items: ViewItem[]; index: number } | null>(null);
  const [ctx, setCtx] = useState<{ x: number; y: number; items: CtxItem[] } | null>(null);
  const dialogs = useFileDialogs();

  const drive = state.drives.find((d) => d.id === sel.drive);
  const here = sel.rel.split("/").pop() || drive?.name || "";
  const byName = useMemo(() => new Map((entries || []).map((e) => [e.name, e])), [entries]);
  const sorted = useMemo(() => sortEntries(entries, view.sortKeys), [entries, view.sortKeys]);
  const groups = useMemo(() => groupEntries(sorted, view.group), [sorted, view.group]);
  const selection = useSelection(sorted, here);
  const { selected, setSelected, anchor, folderPanel, setFolderPanel, scrollFacts } = selection;
  const rows = useRowDrag(entries);
  const act = useFileActions(sorted, selection, setPreview, rows.setDragged);
  const drag = useDragSelect({
    selected,
    movable: can.move,
    select: (names, near) => {
      setSelected(names);
      setFolderPanel(null);
      if (near !== undefined) anchor.current = near;
    },
  });
  // The sidebar shows the one selected thing (a plain click selects one; a Ctrl/Shift selection shows none); with
  // nothing selected, the folder panel "Properties" on blank space left.
  const selEntry = selected.size === 1 ? byName.get([...selected][0]) || null : null;
  const shown: DetailsInfo | null = selEntry
    ? { entry: selEntry, rel: act.rel(selEntry.name), name: selEntry.name }
    : folderPanel
      ? { entry: null, rel: folderPanel.rel, name: folderPanel.name }
      : null;
  // (While a box is drawn the sidebar stays as it was: coming and going, it would move the list under the pointer.)
  const held = useRef<DetailsInfo | null>(null);
  if (!drag.drawing) held.current = shown;
  const info = held.current;

  const m: MenuDeps = {
    t,
    relHere: sel.rel,
    here,
    ...view,
    changed,
    can,
    byName,
    selection,
    act,
    ...dialogs,
  };
  useListKeys(sorted, byName, selection, act, can, !!ctx);
  const rowEvents = rowEventsOf(rows, selection, act, drag, can.move, (e) => itemMenu(m, e), setCtx);

  const viewer = preview && (
    <Viewer
      drive={sel.drive}
      items={preview.items}
      index={preview.index}
      beside={beside}
      onClose={() => setPreview(null)}
      onBeside={() => view.setBesideKept(!beside)}
      onSaved={changed}
    />
  );
  return (
    <div className="dv-files">
      <FilesBar
        find={find}
        setFind={setFind}
        grid={grid}
        setGrid={view.setGridKept}
        canMkdir={can.mkdir}
        onNewFolder={() => dialogs.setAskFolder(true)}
      />
      <div className="dv-split">
        <div
          ref={drag.list}
          className={`dv-body${drag.drawing ? " drawing" : ""}`}
          onPointerDown={drag.onPointerDown}
          onContextMenu={(ev) => {
            ev.preventDefault();
            setCtx({ x: ev.clientX, y: ev.clientY, items: bgMenu(m) });
          }}
          onClick={(ev) => {
            if (!(ev.target as HTMLElement).closest(".dv-row, .dv-cell, .dv-head")) {
              selection.clear(true);
            }
          }}
        >
          <FileList
            entries={entries}
            groups={groups}
            find={find}
            grid={grid}
            selected={selected}
            dragged={rows.dragged}
            dropOn={rows.dropOn}
            colours={colours}
            rowEvents={rowEvents}
            act={act}
            sortKeys={view.sortKeys}
            sortBy={view.sortBy}
            cols={view.cols}
            setCols={view.setCols}
          />
          <div ref={drag.box} className="dv-select-box" />
        </div>
        {preview && beside && (
          <>
            <div
              className="dv-divider"
              title={t("viewer.dividerTip")}
              onPointerDown={(e) => {
                e.preventDefault();
                dragWidth(
                  paneW,
                  e.clientX,
                  view.setPaneW,
                  (w) => localStorage.setItem("drive-pane", JSON.stringify(w)),
                  260,
                  Math.max(300, innerWidth - 520),
                );
              }}
            />
            <aside className="dv-pane" style={{ width: paneW }}>
              {viewer}
            </aside>
          </>
        )}
        {/* The sidebar: what the one selected thing is (Details.tsx). It lies away while the viewer is open beside
            the list, so the two never squeeze the list between them (it is there again when the viewer closes). */}
        {info && !(preview && beside) && (
          <Details
            drive={sel.drive}
            info={info}
            version={version}
            scrollFacts={scrollFacts}
            color={colours[info.rel]}
            onOpen={act.openEntry}
            onManage={(relPath, name, dir) => dialogs.setManage({ rel: relPath, name, dir })}
            onClose={() => selection.clear(true)}
          />
        )}
      </div>
      <div className="dv-foot">
        <span>
          {selected.size
            ? t("list.selected", { count: selected.size })
            : t("list.items", { count: entries?.length ?? 0 })}
        </span>
      </div>
      {preview && !beside && viewer}
      {ctx && <CtxMenu x={ctx.x} y={ctx.y} items={ctx.items} onClose={() => setCtx(null)} />}
      <FilesDialogs dialogs={dialogs} colours={colours} setColours={setColours} fail={act.fail} />
    </div>
  );
}
