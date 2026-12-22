// Opening a file in a tab (or going to its tab), closing one, and going to a place in a file. `took`: the person
// went somewhere of their own, which pauses follow while the harness works.
import { useCallback } from "react";
import { askConfirm } from "../../Ask";
import { baseName } from "../files";
import { activate, addTab, focusedOf, mapTabs, tabsOf, type Tab } from "../space";
import type { WithEditors } from "./stages";

export function useOpenFile({
  now,
  want,
  wantFocus,
  setSpace,
  ed,
  loadDoc,
  setPeek,
  t,
  dropTab,
  setPaused,
}: WithEditors) {
  /** Opens a file in a tab of the group the person was in last (or goes to its tab, wherever it is). `pin`: to stay;
   *  without it, it takes the place of the tab that is only being looked at. `auto`: follow did it (the person stays
   *  in the group they're in). */
  const openFile = useCallback(
    (
      path: string,
      o: {
        pin?: boolean;
        line?: number;
        diff?: boolean;
        auto?: boolean;
        focus?: boolean;
        ro?: boolean;
        at?: Tab["at"];
        web?: Tab["web"];
        group?: string;
      } = {},
    ) => {
      const { space: s, docs: ds } = now.current;
      const had = tabsOf(s).find((t) => t.path === path);
      if (o.line) want.current = { path, line: o.line, point: true };
      if (o.focus) wantFocus.current = path;
      if (had) {
        setSpace((x) =>
          activate(
            mapTabs(x, (t) => (t.path === path ? { ...t, preview: t.preview && !o.pin, diff: o.diff ?? t.diff } : t)),
            path,
            !o.auto,
          ),
        );
        // Shown already: the line and the keyboard go there at once.
        if (ed.current?.shown(path)) {
          if (o.line && want.current?.path === path) {
            want.current = null;
            ed.current.reveal(path, o.line, true);
          }
          if (o.focus) {
            wantFocus.current = "";
            ed.current.focus(path);
          }
        }
        if (ds[path]?.state === "error") loadDoc(had);
      } else {
        const tab: Tab = { path, preview: !o.pin, diff: o.diff, ro: o.ro, at: o.at, web: o.web };
        const back = focusedOf(s)?.active ?? null;
        setSpace((x) =>
          tabsOf(x).some((t) => t.path === path)
            ? x
            : addTab(x, tab, { group: o.group, busy: (p) => !!now.current.docs[p]?.dirty, focus: !o.auto }),
        );
        loadDoc(tab, o.auto ? { auto: back } : {});
      }
      setPeek(false);
      // (A file the person opens shows, where only the chat did; one that follow opens waits behind it.)
      const { inside } = now.current;
      if (!o.auto && inside?.shows === "chat") inside.setShows("both");
    },
    [loadDoc],
  );
  const closeTab = useCallback(
    async (path: string) => {
      if (
        now.current.docs[path]?.dirty &&
        !(await askConfirm({
          ask: t("codeSpace.close.confirm", { file: baseName(path) }),
          ok: t("codeSpace.close.ok"),
          danger: true,
        }))
      )
        return;
      dropTab(path);
      // (The last file closed: the chat has the room again.)
      const { inside, tabs } = now.current;
      if (inside?.shows === "both" && tabs.every((t) => t.path === path)) inside.setShows("chat");
    },
    [dropTab],
  );
  // ---- Follow: the editor goes where the harness is, until the person goes elsewhere ----
  const took = useCallback(() => {
    const s = now.current;
    if (s.follow && !s.paused && (s.busy || s.activity?.live)) setPaused(true);
  }, []);
  /** Opens a file to stay and goes to a place in it (what the side bar's tabs and the editor's parts ask for). */
  const openAt = useCallback(
    (path: string, at?: { line: number; col?: number; endCol?: number }) => {
      took();
      openFile(path, { pin: true, focus: true, line: at?.line });
      if (!at?.col) return;
      let n = 0;
      const t = window.setInterval(() => {
        if (ed.current?.select(path, at.line, at.col, at.endCol) || ++n > 80) clearInterval(t);
      }, 50);
    },
    [openFile, took],
  );
  return { openFile, closeTab, took, openAt };
}
export type OpenFilePart = ReturnType<typeof useOpenFile>;
