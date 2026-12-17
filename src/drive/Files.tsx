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
import {
  AppWindow,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronRight,
  Download,
  ExternalLink,
  FilePlus,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Info,
  KeyRound,
  LayoutGrid,
  List,
  Menu,
  Pencil,
  Palette,
  RefreshCw,
  Search,
  Share2,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DriveEntry, DriveGroupBy, DriveSortKey } from "../../shared/drive";
import type { GuestMay } from "../../shared/drive-share";
import { collator, formatDate } from "../i18n/format";
import {
  fileUrl,
  viewUrl,
  fmtSize,
  fmtWhen,
  folderColourDel,
  folderColourPut,
  folderColoursGet,
  get,
  q as onDrive,
  recordOpened,
  send,
  thumbUrl,
  typeName,
} from "./api";
import { ColourDialog } from "./ColourDialog";
import { CtxMenu, type CtxItem } from "./CtxMenu";
import { Details, type DetailsInfo } from "./Details";
import { dragCard, type DragCard } from "./dragCard";
import { useDragSelect } from "./dragSelect";
import { useDrive } from "./DriveView";
import { FileGlyph } from "./FileGlyph";
import { GUEST } from "./guest";
import { ManageDialog } from "./ManageDialog";
import { AppLinkDialog } from "./AppLinkDialog";
import { NameDialog } from "./NameDialog";
import { Viewer, type ViewItem } from "./Viewer";
import { openPictures } from "../PictureView";

const VIEWABLE = new Set(["image", "video", "pdf", "text"]);
/** The colour a folder wears when it has no colour of its own (--dv-folder's dark value); the picker starts there. */
const FOLDER_DEFAULT = "#e3b341";
type Cols = { date: number; type: number; size: number };
const COLS: Cols = { date: 160, type: 170, size: 90 };
const kept = <T,>(key: string, fallback: T): T => {
  try {
    const v = JSON.parse(localStorage.getItem(key) || "null");
    return v ?? fallback;
  } catch {
    return fallback;
  }
};

export function Files() {
  const { t } = useTranslation("drive");
  const {
    state,
    sel,
    go,
    up,
    back,
    fwd,
    canBack,
    canFwd,
    toast,
    uploadInto,
    version,
    changed,
    openSide,
    active,
    canUpload,
    setCanUpload,
  } = useDrive();
  const [entries, setEntries] = useState<DriveEntry[] | null>(null);
  // What may be changed in the folder on screen: everything for the owner; for a guest, what the share grants there
  // (its listing says; the share server checks each change again).
  const [guestMay, setGuestMay] = useState<GuestMay | null>(null);
  const can = GUEST
    ? { delete: !!guestMay?.delete, rename: !!guestMay?.rename, move: !!guestMay?.move, mkdir: !!guestMay?.mkdir }
    : { delete: true, rename: true, move: true, mkdir: true };
  const [find, setFind] = useState("");
  const [sortKeys, setSortKeys] = useState<DriveSortKey[]>([{ by: "name", dir: 1 }]);
  const [group, setGroup] = useState<DriveGroupBy>(() => kept("drive-group", "none"));
  const [grid, setGrid] = useState<boolean>(() => kept("drive-grid", false));
  const [cols, setCols] = useState<Cols>(() => ({ ...COLS, ...kept<Partial<Cols>>("drive-cols", {}) }));
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameTo, setRenameTo] = useState("");
  const [dropOn, setDropOn] = useState<string | null>(null);
  // What's being dragged (faint in the list meanwhile, and until it's gone from there), and the card it's seen as.
  const [dragged, setDragged] = useState<Set<string>>(new Set());
  const card = useRef<DragCard | null>(null),
    dropped = useRef(false);
  useEffect(() => {
    setDragged(new Set());
  }, [entries]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const anchor = useRef<string | null>(null);
  const [preview, setPreview] = useState<{ items: ViewItem[]; index: number } | null>(null);
  const [beside, setBeside] = useState<boolean>(() => kept("drive-beside", true));
  const [paneW, setPaneW] = useState<number>(() => kept("drive-pane", 440));
  const [ctx, setCtx] = useState<{ x: number; y: number; items: CtxItem[] } | null>(null);
  const [askFolder, setAskFolder] = useState(false);
  const [manage, setManage] = useState<{ rel: string; name: string; dir: boolean } | null>(null);
  // (A link for apps to a folder: the owner's, or a guest's as them, AppLinkDialog.)
  const [appLink, setAppLink] = useState<{ rel: string; name: string } | null>(null);
  const appLinkItem = (r: string, name: string): CtxItem => ({
    id: "applink",
    icon: KeyRound,
    label: t("menu.appLink"),
    onPick: () => setAppLink({ rel: r, name }),
  });
  // The colours folders wear (server/drive/folder-colours.ts): { rel: "#rrggbb" }, read again when files changed.
  const [colours, setColours] = useState<Record<string, string>>({});
  const [colouring, setColouring] = useState<string | null>(null);
  // The sidebar shows the one selected thing; with nothing selected, "Properties" on blank space shows the folder on
  // screen (its own panel), and the menu's Properties item scrolls the sidebar to the thing's file details.
  const [folderPanel, setFolderPanel] = useState<{ rel: string; name: string } | null>(null);
  const [scrollFacts, setScrollFacts] = useState(0);
  const filePick = useRef<HTMLInputElement>(null);
  const fail = (e: unknown) => toast((e as Error).message, true);

  const drive = state.drives.find((d) => d.id === sel.drive);
  useEffect(() => {
    if (!sel.drive) return;
    let live = true;
    get<{ entries: DriveEntry[]; upload?: boolean; may?: GuestMay }>(
      `/list${onDrive(sel.drive)}${sel.rel ? `&dir=${encodeURIComponent(sel.rel)}` : ""}${find ? `&q=${encodeURIComponent(find)}` : ""}`,
    ).then(
      (r) => {
        if (live) {
          setEntries(r.entries);
          if (GUEST) {
            setCanUpload(!!r.upload);
            setGuestMay(r.may || null);
          }
        }
      },
      (e) => {
        if (live) {
          setEntries([]);
          fail(e);
        }
      },
    );
    return () => {
      live = false;
    };
  }, [sel.drive, sel.rel, find, version]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setSelected(new Set());
    anchor.current = null;
  }, [sel.drive, sel.rel]);
  useEffect(() => {
    if (!sel.drive) return;
    let live = true;
    folderColoursGet(sel.drive).then(
      (r) => {
        if (live) setColours(r.colours);
      },
      () => {
        /* the colours are a nicety: none is fine */
      },
    );
    return () => {
      live = false;
    };
  }, [sel.drive, version]);

  const crumbs = sel.rel ? sel.rel.split("/") : [];
  const rel = (name: string) => (sel.rel ? `${sel.rel}/${name}` : name);
  const byName = useMemo(() => new Map((entries || []).map((e) => [e.name, e])), [entries]);
  // The sidebar shows the one selected thing (a plain click selects one; a Ctrl/Shift selection shows none); with
  // nothing selected, the folder panel "Properties" on blank space left. Navigation clears that panel.
  useEffect(() => {
    setFolderPanel(null);
  }, [sel.drive, sel.rel]);
  const selEntry = selected.size === 1 ? byName.get([...selected][0]) || null : null;
  const drag = useDragSelect({
    selected,
    movable: can.move,
    select: (names, near) => {
      setSelected(names);
      setFolderPanel(null);
      if (near !== undefined) anchor.current = near;
    },
  });
  const shown: DetailsInfo | null = selEntry
    ? { entry: selEntry, rel: rel(selEntry.name), name: selEntry.name }
    : folderPanel
      ? { entry: null, rel: folderPanel.rel, name: folderPanel.name }
      : null;
  // (While a box is drawn the sidebar stays as it was: coming and going, it would move the list under the pointer.)
  const held = useRef<DetailsInfo | null>(null);
  if (!drag.drawing) held.current = shown;
  const info = held.current;
  const sorted = useMemo(() => {
    const c = collator();
    return [...(entries || [])].sort((a, b) => {
      if (a.dir !== b.dir) return a.dir ? -1 : 1;
      for (const k of sortKeys) {
        const r =
          k.by === "name"
            ? c.compare(a.name, b.name)
            : k.by === "date"
              ? a.mtime - b.mtime
              : k.by === "size"
                ? a.size - b.size
                : c.compare(typeName(a), typeName(b));
        if (r) return r * k.dir;
      }
      return c.compare(a.name, b.name);
    });
  }, [entries, sortKeys]);
  const groups = useMemo(() => {
    if (group === "none") return [{ label: "", items: sorted }];
    const out: { label: string; items: DriveEntry[] }[] = [];
    for (const e of sorted) {
      const k = group === "type" ? typeName(e) : formatDate(e.mtime, { month: "long", year: "numeric" });
      const last = out.find((g) => g.label === k);
      if (last) last.items.push(e);
      else out.push({ label: k, items: [e] });
    }
    return out;
  }, [sorted, group]);

  const keep =
    <T,>(key: string, set: (v: T) => void) =>
    (v: T) => {
      set(v);
      localStorage.setItem(key, JSON.stringify(v));
    };
  const setGridKept = keep("drive-grid", setGrid),
    setGroupKept = keep<DriveGroupBy>("drive-group", setGroup),
    setBesideKept = keep("drive-beside", setBeside);

  const openEntry = (e: DriveEntry) => {
    if (e.dir) return go({ drive: sel.drive, rel: rel(e.name) });
    if (!VIEWABLE.has(e.kind)) return toast(t("act.notViewable", { name: e.name }), true);
    recordOpened(sel.drive, rel(e.name)); // (the activity's "open", and the sidebar's "Last opened")
    // (A picture opens in the picture viewer the rest of Archmarshal uses, with the folder's other pictures to click
    // through; videos, PDFs and texts in Drive's own viewer, the arrows stepping through those of the folder.)
    if (e.kind === "image") {
      const pics = sorted.filter((x) => !x.dir && x.kind === "image");
      return openPictures(
        pics.map((x) => ({ src: viewUrl(sel.drive, rel(x.name)), title: x.name })),
        pics.findIndex((x) => x.name === e.name),
      );
    }
    const items = sorted
      .filter((x) => !x.dir && VIEWABLE.has(x.kind) && x.kind !== "image")
      .map((x) => ({ path: rel(x.name), name: x.name, kind: x.kind as ViewItem["kind"] }));
    setPreview({
      items,
      index: Math.max(
        0,
        items.findIndex((x) => x.name === e.name),
      ),
    });
  };
  const download = (e: DriveEntry) => {
    const a = document.createElement("a");
    a.href = fileUrl(sel.drive, rel(e.name), e.name);
    a.download = e.name;
    a.click();
  };
  const startRename = (name: string) => {
    setRenaming(name);
    setRenameTo(name);
  };
  const doRename = (from: string) => {
    const to = renameTo.trim();
    setRenaming(null);
    if (!to || to === from) return;
    send(`/rename${onDrive(sel.drive)}`, { dir: sel.rel, from, to }).then(() => {
      toast(t("act.renamedTo", { name: to }));
      changed();
    }, fail);
  };
  const doDelete = (names: string[]) =>
    send(`/delete${onDrive(sel.drive)}`, { items: names.map(rel) }).then(() => {
      toast(names.length === 1 ? t("act.trashed", { name: names[0] }) : t("act.trashedMany", { count: names.length }));
      setSelected(new Set());
      changed();
    }, fail);
  const doMove = (names: string[], to: string) =>
    send(`/move${onDrive(sel.drive)}`, { from: sel.rel, to, items: names }).then(
      () => {
        toast(names.length === 1 ? t("act.moved", { name: names[0] }) : t("act.movedMany", { count: names.length }));
        setSelected(new Set());
        anchor.current = null;
        changed();
      },
      (e) => {
        setDragged(new Set());
        fail(e);
        changed();
      },
    ); // (some of them may have gone before the one that didn't)
  const newText = () =>
    send<{ name: string }>(`/write${onDrive(sel.drive)}`, {
      dir: sel.rel,
      name: t("act.newTextName"),
      content: "",
      create: true,
    }).then((r) => {
      changed();
      startRename(r.name);
    }, fail);

  const clickRow = (ev: React.MouseEvent, name: string, right = false) => {
    setFolderPanel(null); // (the sidebar follows the selection now, not the folder panel)
    if (right) {
      if (!selected.has(name)) {
        setSelected(new Set([name]));
        anchor.current = name;
      }
      return;
    }
    if (ev.ctrlKey || ev.metaKey) {
      setSelected((p) => {
        const n = new Set(p);
        if (n.has(name)) n.delete(name);
        else n.add(name);
        return n;
      });
      anchor.current = name;
    } else if (ev.shiftKey && anchor.current) {
      const a = sorted.findIndex((x) => x.name === anchor.current),
        b = sorted.findIndex((x) => x.name === name);
      if (a >= 0 && b >= 0) setSelected(new Set(sorted.slice(Math.min(a, b), Math.max(a, b) + 1).map((x) => x.name)));
    } else {
      setSelected(new Set([name]));
      anchor.current = name;
    }
  };
  const sortBy = (by: DriveSortKey["by"], add: boolean) =>
    setSortKeys((p) =>
      add
        ? p.some((k) => k.by === by)
          ? p.map((k) => (k.by === by ? ({ ...k, dir: k.dir === 1 ? -1 : 1 } as DriveSortKey) : k))
          : [...p, { by, dir: 1 }]
        : p.length === 1 && p[0].by === by
          ? [{ by, dir: p[0].dir === 1 ? -1 : 1 }]
          : [{ by, dir: 1 }],
    );

  /** "Properties" on blank space (and Alt+Enter with nothing selected): the sidebar shows the folder on screen,
   *  scrolled to its file details. */
  const showFolderDetails = () => {
    setSelected(new Set());
    anchor.current = null;
    setFolderPanel({ rel: sel.rel, name: crumbs.at(-1) || drive?.name || "" });
    setScrollFacts((n) => n + 1);
  };

  // The keys of the list (not while Drive is out of sight, or something else has the keyboard).
  useEffect(() => {
    if (!active) return;
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.("input, textarea, dialog, .dv-ctx, [contenteditable]") || ctx) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setSelected(new Set(sorted.map((x) => x.name)));
      } else if (e.key === "F5") {
        e.preventDefault();
        changed();
      } else if (e.key === "F2" && selected.size === 1 && can.rename) {
        e.preventDefault();
        startRename([...selected][0]);
      } else if (e.key === "Delete" && selected.size && can.delete) {
        e.preventDefault();
        void doDelete([...selected]);
      } else if (e.key === "Escape" && selected.size) {
        setSelected(new Set());
        anchor.current = null;
      } else if (e.key === "Enter" && e.altKey) {
        e.preventDefault();
        if (selected.size === 1) setScrollFacts((n) => n + 1);
        else showFolderDetails();
      } else if (e.key === "Enter" && selected.size === 1) {
        const one = byName.get([...selected][0]);
        if (one) openEntry(one);
      } else if (e.key === "Backspace" && sel.rel) {
        e.preventDefault();
        up();
      }
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  });

  const reveal = (p: string) => () => void send(`/reveal${onDrive(sel.drive)}`, { path: p }).catch(fail);
  const colName = (by: DriveSortKey["by"]) =>
    by === "name" ? t("cols.name") : by === "date" ? t("cols.date") : by === "type" ? t("cols.type") : t("cols.size");
  const folderMenu = (): CtxItem[] => [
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
        label: colName(by),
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
    ...(GUEST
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
  const itemMenu = (e: DriveEntry): CtxItem[] => {
    const many = selected.has(e.name) && selected.size > 1,
      names = many ? [...selected] : [e.name];
    const files = names.map((n) => byName.get(n)).filter((x): x is DriveEntry => !!x && !x.dir);
    const props: CtxItem = {
      id: "props",
      icon: Info,
      label: t("menu.properties"),
      keys: "Alt+Enter",
      onPick: () => {
        setSelected(new Set([e.name]));
        anchor.current = e.name;
        setFolderPanel(null);
        setScrollFacts((n) => n + 1);
      },
    };
    if (GUEST)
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
        ...(e.dir && !many ? [appLinkItem(rel(e.name), e.name)] : []),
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
        ...folderMenu(),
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
      ...(e.dir && !many ? [appLinkItem(rel(e.name), e.name)] : []),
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
      ...(many
        ? []
        : [
            {
              id: "props",
              icon: Info,
              label: t("menu.properties"),
              keys: "Alt+Enter",
              onPick: () => {
                setSelected(new Set([e.name]));
                anchor.current = e.name;
                setFolderPanel(null);
                setScrollFacts((n) => n + 1);
              },
            },
          ]),
      { id: "sep2", sep: true },
      ...folderMenu(),
    ];
  };
  const here = sel.rel.split("/").pop() || drive?.name || "";
  const bgMenu = (): CtxItem[] =>
    GUEST
      ? [
          ...folderMenu(),
          { id: "sep3", sep: true },
          appLinkItem(sel.rel, here),
          { id: "props", icon: Info, label: t("menu.properties"), keys: "Alt+Enter", onPick: showFolderDetails },
        ]
      : [
          ...folderMenu(),
          { id: "sep3", sep: true },
          {
            id: "share",
            icon: Share2,
            label: t("menu.share"),
            onPick: () => setManage({ rel: sel.rel, name: sel.rel.split("/").pop() || drive?.name || "", dir: true }),
          },
          appLinkItem(sel.rel, here),
          { id: "props", icon: Info, label: t("menu.properties"), keys: "Alt+Enter", onPick: showFolderDetails },
          { id: "reveal", icon: ExternalLink, label: t("menu.reveal"), onPick: reveal(sel.rel) },
        ];

  // Dragging: a column's left edge (it gets wider to the left), and the divider before the viewer beside the list.
  const dragWidth = (
    start: number,
    from: number,
    set: (w: number) => void,
    done: (w: number) => void,
    min: number,
    max: number,
    flip = 1,
  ) => {
    let w = start;
    const move = (e: PointerEvent) => {
      w = Math.max(min, Math.min(max, start + (from - e.clientX) * flip));
      set(w);
    };
    const stop = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", stop);
      document.body.classList.remove("dv-resizing");
      done(w);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", stop);
    document.body.classList.add("dv-resizing");
  };
  const colGrip = (c: keyof Cols) => (
    <span
      className="dv-col-grip"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        dragWidth(
          cols[c],
          e.clientX,
          (w) => setCols((x) => ({ ...x, [c]: w })),
          () =>
            setCols((x) => {
              localStorage.setItem("drive-cols", JSON.stringify(x));
              return x;
            }),
          70,
          420,
        );
      }}
    />
  );
  const head = (by: DriveSortKey["by"]) => {
    const i = sortKeys.findIndex((k) => k.by === by),
      k = i >= 0 ? sortKeys[i] : null;
    return (
      <button
        type="button"
        className={`dv-col dv-col-${by}${k ? " on" : ""}`}
        title={k ? t("cols.sortedTip", { column: colName(by) }) : t("cols.sortTip", { column: colName(by) })}
        onClick={(ev) => sortBy(by, ev.ctrlKey || ev.metaKey)}
      >
        {by !== "name" && colGrip(by)}
        <span>{colName(by)}</span>
        {k && (k.dir === 1 ? <ArrowUp /> : <ArrowDown />)}
        {k && sortKeys.length > 1 && <sup>{i + 1}</sup>}
      </button>
    );
  };
  const takes = (e: DriveEntry) => (ev: React.DragEvent) => {
    if (e.dir && !dragged.has(e.name) && ev.dataTransfer.types.includes("text/drive-entry")) {
      ev.preventDefault();
      setDropOn(e.name);
      card.current?.over(true);
    }
  };
  const rowEvents = (e: DriveEntry) => ({
    draggable: can.move && renaming !== e.name,
    "data-name": e.name,
    onDragStart: (ev: React.DragEvent<HTMLElement>) => {
      if (drag.pressed.current) return ev.preventDefault();
      const names = selected.has(e.name) && selected.size > 1 ? [...selected] : [e.name],
        going = new Set(names);
      ev.dataTransfer.setData("text/drive-entry", JSON.stringify(names));
      ev.dataTransfer.effectAllowed = "move";
      dropped.current = false;
      card.current = dragCard(
        ev.nativeEvent,
        ev.currentTarget,
        [...(drag.list.current?.querySelectorAll<HTMLElement>("[data-name]") || [])].filter((x) =>
          going.has(x.dataset.name!),
        ),
        e.name,
        names.length,
      );
      setTimeout(() => setDragged(going), 0); // (not within the dragstart: dragCard.ts)
    },
    // (On the way in as well: a drop just as the pointer gets to another part of the row counts too.)
    onDragEnter: takes(e),
    onDragOver: takes(e),
    onDragLeave: (ev: React.DragEvent<HTMLElement>) => {
      if (ev.currentTarget.contains(ev.relatedTarget as Node | null)) return;
      if (e.dir) card.current?.over(false);
      setDropOn((d) => (d === e.name ? null : d));
    },
    onDrop: (ev: React.DragEvent<HTMLElement>) => {
      setDropOn(null);
      if (!e.dir || !can.move || dragged.has(e.name)) return;
      let names: string[] = [];
      try {
        names = JSON.parse(ev.dataTransfer.getData("text/drive-entry") || "[]");
      } catch {
        /* not ours */
      }
      if (names.length) {
        ev.preventDefault();
        ev.stopPropagation();
        dropped.current = true;
        card.current?.into(ev.currentTarget);
        void doMove(names, rel(e.name));
      }
    },
    onDragEnd: () => {
      setDropOn(null);
      card.current = null;
      if (!dropped.current) setTimeout(() => setDragged(new Set()), 0);
    },
    onClick: (ev: React.MouseEvent) => clickRow(ev, e.name),
    onDoubleClick: () => openEntry(e),
    onContextMenu: (ev: React.MouseEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      clickRow(ev, e.name, true);
      setCtx({ x: ev.clientX, y: ev.clientY, items: itemMenu(e) });
    },
  });
  const nameOf = (e: DriveEntry) =>
    renaming === e.name ? (
      <input
        className="dv-rename"
        autoFocus
        value={renameTo}
        onChange={(ev) => setRenameTo(ev.target.value)}
        onClick={(ev) => ev.stopPropagation()}
        onFocus={(ev) => {
          const dot = e.dir ? -1 : ev.target.value.lastIndexOf(".");
          ev.target.setSelectionRange(0, dot > 0 ? dot : ev.target.value.length);
        }}
        onKeyDown={(ev) => {
          ev.stopPropagation();
          if (ev.key === "Enter") doRename(e.name);
          if (ev.key === "Escape") setRenaming(null);
        }}
        onBlur={() => doRename(e.name)}
      />
    ) : (
      <span className="dv-name">{e.name}</span>
    );
  const colsStyle = {
    "--dv-date": `${cols.date}px`,
    "--dv-type": `${cols.type}px`,
    "--dv-size": `${cols.size}px`,
  } as React.CSSProperties;

  const body = !entries ? (
    <div className="empty">{t("loading")}</div>
  ) : !entries.length ? (
    <div className="empty">{find ? t("list.nothingFound", { q: find }) : t("list.empty")}</div>
  ) : grid ? (
    groups.map((g) => (
      <Fragment key={g.label}>
        {g.label && (
          <div className="dv-group">
            {g.label}
            <span>{g.items.length}</span>
          </div>
        )}
        <div className="dv-grid">
          {g.items.map((e) => (
            <div
              key={e.name}
              role="button"
              tabIndex={-1}
              className={`dv-cell${selected.has(e.name) ? " on" : ""}${dragged.has(e.name) ? " dragged" : ""}${dropOn === e.name ? " drop" : ""}`}
              title={e.name}
              {...rowEvents(e)}
            >
              <span className="dv-pic">
                {e.kind === "image" ? (
                  <img
                    src={thumbUrl(sel.drive, rel(e.name))}
                    loading="lazy"
                    alt=""
                    draggable={false}
                    onError={(ev) => {
                      (ev.target as HTMLImageElement).style.display = "none";
                    }}
                  />
                ) : (
                  <FileGlyph
                    name={e.name}
                    kind={e.kind}
                    dir={e.dir}
                    full={e.hasKids}
                    size={40}
                    color={colours[rel(e.name)]}
                  />
                )}
              </span>
              {nameOf(e)}
              <small>{e.dir ? t("list.folderSub") : fmtSize(e.size)}</small>
            </div>
          ))}
        </div>
      </Fragment>
    ))
  ) : (
    <div className="dv-table" style={colsStyle}>
      <div className="dv-head">
        {head("name")}
        {head("date")}
        {head("type")}
        {head("size")}
      </div>
      {groups.map((g) => (
        <Fragment key={g.label}>
          {g.label && (
            <div className="dv-group">
              {g.label}
              <span>{g.items.length}</span>
            </div>
          )}
          {g.items.map((e) => (
            <div
              key={e.name}
              className={`dv-row${selected.has(e.name) ? " on" : ""}${dragged.has(e.name) ? " dragged" : ""}${dropOn === e.name ? " drop" : ""}`}
              {...rowEvents(e)}
            >
              <span className="dv-c-name">
                <FileGlyph name={e.name} kind={e.kind} dir={e.dir} full={e.hasKids} color={colours[rel(e.name)]} />
                {nameOf(e)}
              </span>
              <span className="dv-c-quiet">{fmtWhen(e.mtime)}</span>
              <span className="dv-c-quiet">{typeName(e)}</span>
              <span className="dv-c-quiet dv-c-size">{e.dir ? "" : fmtSize(e.size)}</span>
            </div>
          ))}
        </Fragment>
      ))}
    </div>
  );

  const viewer = preview && (
    <Viewer
      drive={sel.drive}
      items={preview.items}
      index={preview.index}
      beside={beside}
      onClose={() => setPreview(null)}
      onBeside={() => setBesideKept(!beside)}
      onSaved={changed}
    />
  );
  return (
    <div className="dv-files">
      <div className="dv-bar">
        <button type="button" className="icon-btn dv-menu" title={t("bar.menuTip")} onClick={openSide}>
          <Menu />
        </button>
        <button type="button" className="icon-btn" title={t("bar.backTip")} disabled={!canBack} onClick={back}>
          <ArrowLeft />
        </button>
        <button type="button" className="icon-btn" title={t("bar.forwardTip")} disabled={!canFwd} onClick={fwd}>
          <ArrowRight />
        </button>
        <button type="button" className="icon-btn" title={t("bar.upTip")} disabled={!sel.rel} onClick={up}>
          <ArrowUp />
        </button>
        <nav className="dv-crumbs">
          <button
            type="button"
            className="dv-crumb dv-crumb-drive"
            title={drive?.path}
            onClick={() => go({ drive: sel.drive, rel: "" })}
          >
            {GUEST ? (
              <FileGlyph name={drive?.name || ""} kind="" dir={!/\.[^.]+$/.test(drive?.name || "")} full size={16} />
            ) : (
              <HardDrive style={drive ? { color: drive.color } : undefined} />
            )}
            {drive?.name}
          </button>
          {crumbs.map((c, i) => (
            <Fragment key={i}>
              <ChevronRight className="dv-crumb-sep" />
              <button
                type="button"
                className="dv-crumb"
                onClick={() => go({ drive: sel.drive, rel: crumbs.slice(0, i + 1).join("/") })}
              >
                {c}
              </button>
            </Fragment>
          ))}
        </nav>
        <span className="fill" />
        <label className="dv-find">
          <Search />
          <input placeholder={t("bar.findPlaceholder")} value={find} onChange={(e) => setFind(e.target.value)} />
          {find && (
            <button type="button" className="icon-btn" title={t("bar.clearTip")} onClick={() => setFind("")}>
              <X />
            </button>
          )}
        </label>
        <button type="button" className="icon-btn" title={t("bar.refreshTip")} onClick={changed}>
          <RefreshCw />
        </button>
        <button
          type="button"
          className="icon-btn"
          title={grid ? t("bar.listTip") : t("bar.gridTip")}
          onClick={() => setGridKept(!grid)}
        >
          {grid ? <List /> : <LayoutGrid />}
        </button>
        {can.mkdir && (
          <button type="button" className="icon-btn" title={t("bar.newFolderTip")} onClick={() => setAskFolder(true)}>
            <FolderPlus />
          </button>
        )}
        {canUpload && (
          <button
            type="button"
            className="btn primary small"
            title={t("bar.uploadTip")}
            onClick={() => filePick.current?.click()}
          >
            <Upload />
            {t("bar.upload")}
          </button>
        )}
        <input
          ref={filePick}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files?.length) void uploadInto(e.target.files);
            e.target.value = "";
          }}
        />
      </div>
      <div className="dv-split">
        <div
          ref={drag.list}
          className={`dv-body${drag.drawing ? " drawing" : ""}`}
          onPointerDown={drag.onPointerDown}
          onContextMenu={(ev) => {
            ev.preventDefault();
            setCtx({ x: ev.clientX, y: ev.clientY, items: bgMenu() });
          }}
          onClick={(ev) => {
            if (!(ev.target as HTMLElement).closest(".dv-row, .dv-cell, .dv-head")) {
              setSelected(new Set());
              anchor.current = null;
              setFolderPanel(null);
            }
          }}
        >
          {body}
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
                  setPaneW,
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
            onOpen={openEntry}
            onManage={(relPath, name, dir) => setManage({ rel: relPath, name, dir })}
            onClose={() => {
              setSelected(new Set());
              anchor.current = null;
              setFolderPanel(null);
            }}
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
      {askFolder && (
        <NameDialog
          title={t("dialog.newFolder")}
          label={t("dialog.folderName")}
          placeholder={t("dialog.folderPlaceholder")}
          submit={t("dialog.create")}
          onClose={() => setAskFolder(false)}
          onDone={(name) => send(`/mkdir${onDrive(sel.drive)}`, { dir: sel.rel, name }).then(changed, fail)}
        />
      )}
      {appLink && (
        <AppLinkDialog drive={sel.drive} rel={appLink.rel} name={appLink.name} onClose={() => setAppLink(null)} />
      )}
      {manage && (
        <ManageDialog
          drive={sel.drive}
          rel={manage.rel}
          name={manage.name}
          dir={manage.dir}
          onClose={() => setManage(null)}
          onChange={changed}
        />
      )}
      {colouring !== null && (
        <ColourDialog
          title={t("dialog.colourFolder")}
          initial={colours[colouring] || FOLDER_DEFAULT}
          allowClear
          onClose={() => setColouring(null)}
          onDone={(c) =>
            (c === null
              ? folderColourDel(sel.drive, colouring).then(() =>
                  setColours((p) => {
                    const n = { ...p };
                    delete n[colouring];
                    return n;
                  }),
                )
              : folderColourPut(sel.drive, colouring, c).then(() => setColours((p) => ({ ...p, [colouring]: c })))
            ).catch(fail)
          }
        />
      )}
    </div>
  );
}
