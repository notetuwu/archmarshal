// What the groups of tabs (../EditorGroups) need from code mode's place, made from its state on each render.
import type { EditorCtx } from "../EditorGroups";
import { previewOf } from "../files";
import { activate, evenOut, groupOf, keepOnly, mapTabs, moveTab, resize, tabsOf } from "../space";
import type { WithFollow } from "./stages";

export function editorCtx({
  folder,
  siteN,
  where,
  openWeb,
  openSite,
  setSpace,
  patch,
  now,
  space,
  docs,
  editors,
  liveAt,
  doing,
  gitMap,
  originalOf,
  want,
  wantFocus,
  diffSeen,
  took,
  closeTab,
  save,
  disk,
  keepMine,
  dropTab,
  tabs,
  loadDoc,
  cursorAt,
  openAt,
}: WithFollow): EditorCtx {
  return {
    root: folder || "",
    siteN,
    at: where,
    /** An SVG's picture or Markdown's reading text beside the text (there or not); a page: its preview pane. */
    togglePreview: (path) => {
      const kind = previewOf(path);
      if (kind === "html") openWeb(path);
      else if (kind)
        setSpace((s) => mapTabs(s, (t) => (t.path === path ? { ...t, side: !(t.side ?? kind === "svg") } : t)));
    },
    webAt: (key, path) =>
      setSpace((s) =>
        tabsOf(s).some((t) => t.path === key && t.web && t.web.path !== path)
          ? mapTabs(s, (t) => (t.path === key ? { ...t, web: { ...t.web, path } } : t))
          : s,
      ),
    openSite,
    sized: (path, w, h) => {
      const d = now.current.docs[path]?.dims;
      if (!d || d.w !== w || d.h !== h) patch(path, { dims: { w, h } });
    },
    space,
    docs,
    editors,
    liveAt,
    doing,
    marks: gitMap,
    originalOf,
    want,
    wantFocus,
    diffSeen,
    activate: (path) => {
      if (groupOf(space, path)?.active !== path) took();
      setSpace((s) => activate(s, path));
    },
    close: closeTab,
    pin: (path) => setSpace((s) => mapTabs(s, (t) => (t.path === path ? { ...t, preview: false } : t))),
    toggleDiff: (path) =>
      setSpace((s) => mapTabs(s, (t) => (t.path === path ? { ...t, diff: !t.diff, preview: false } : t))),
    focusGroup: (id) => {
      if (space.focus !== id) took();
      setSpace((s) => (s.focus === id ? s : { ...s, focus: id }));
    },
    move: (path, to) => setSpace((s) => moveTab(s, path, to)),
    resize: (split, i, at) => setSpace((s) => resize(s, split, i, at)),
    evenOut: (split, i) => setSpace((s) => evenOut(s, split, i)),
    closeOthers: (path) => setSpace((s) => keepOnly(s, path, (t) => !!docs[t.path]?.dirty)),
    save: (path, overwrite) => {
      save(path, overwrite);
    },
    reload: (path) => {
      disk(path, true);
    },
    keepMine,
    drop: dropTab,
    retry: (path) => {
      const t = tabs.find((x) => x.path === path);
      if (t) loadDoc(t);
    },
    cursor: cursorAt,
    openAt: (path) => openAt(path),
  };
}
