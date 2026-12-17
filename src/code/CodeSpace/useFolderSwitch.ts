// Another folder: everything starts over, with the tabs it had last time (kept per folder). And a file whose tab is
// gone is forgotten.
import { useEffect } from "react";
import { getInfo, kept } from "../files";
import { EMPTY, fromKept, keptOf, tabsOf, type Space } from "../space";
import type { WithOpen } from "./stages";

export function useFolderSwitch({
  tabs,
  setDocs,
  texts,
  now,
  ed,
  diffSeen,
  folder,
  want,
  setSpace,
  setGit,
  setQuery,
  setLink,
  setIndexed,
  setPaused,
  loadDoc,
  setLoadedFor,
  setInfo,
  loadedFor,
  space,
}: WithOpen) {
  // A file whose tab is gone is forgotten.
  useEffect(() => {
    const openNow = new Set(tabs.map((t) => t.path));
    setDocs((d) =>
      Object.keys(d).every((k) => openNow.has(k))
        ? d
        : Object.fromEntries(Object.entries(d).filter(([k]) => openNow.has(k))),
    );
    for (const k of [...texts.current.keys()]) if (!openNow.has(k)) texts.current.delete(k);
    for (const k of Object.keys(now.current.docs))
      if (!openNow.has(k)) {
        ed.current?.drop(k);
        diffSeen.current.delete(k);
      }
  }, [tabs]);

  // ---- Another folder: everything starts over, with the tabs it had last time ----
  useEffect(() => {
    for (const k of Object.keys(now.current.docs)) ed.current?.drop(k);
    texts.current.clear();
    diffSeen.current.clear();
    want.current = null;
    const next: Space = folder ? fromKept(kept.get<unknown>(`code-panes:${folder}`, null)) : EMPTY;
    now.current = { ...now.current, folder, space: next, tabs: tabsOf(next) };
    setSpace(next);
    setDocs({});
    setGit(null);
    setQuery("");
    setLink("");
    setIndexed(false);
    setPaused(false);
    for (const t of tabsOf(next)) loadDoc(t, { quiet: true });
    setLoadedFor(folder);
    getInfo()
      .then(setInfo)
      .catch(() => {
        /* the recent folders just aren't listed */
      });
  }, [folder, loadDoc]);
  useEffect(() => {
    if (!folder || loadedFor !== folder) return;
    kept.set(`code-panes:${folder}`, keptOf(space.root));
  }, [folder, loadedFor, space]);
}
