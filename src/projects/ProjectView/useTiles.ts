// The tiles of a project's page and their tabs: as they were left (keep.ts), kept as they change, and the ways to open
// a chat (in a tab, or in a tile of its own), go to the Overview, and start a new chat. A tab's key is its chat's id; a
// new chat's tab has a key of its own ("new-3") until it's made with its first message.
import { useCallback, useEffect, useRef, useState } from "react";
import type { ProjectLayout } from "../../../shared/projects";
import {
  activate,
  addTab,
  canSplit,
  focusedOf,
  fromKept,
  groupOf,
  groupsOf,
  keptOf,
  mapGroups,
  moveTab,
  pane,
  tabsOf,
  type Space,
} from "../../code/space";
import { saveLayout } from "../keep";
import { HOME, type PChat } from "./types";

export function useTiles(projectId: string, layout: ProjectLayout, byId: Map<string, PChat>) {
  // A tab's key is its chat's id; a new chat's tab has a key of its own ("new-3") until it's made with its first
  // message, and keeps that key for as long as this page is open (`made` says which chat it became).
  const [made, setMade] = useState<Record<string, string>>({});
  const chatOf = (key: string) => made[key] || (byId.has(key) ? key : "");
  const keyOf = useCallback((chat: string) => Object.keys(made).find((k) => made[k] === chat) || chat, [made]);
  const drafts = useRef(0);
  /** The new chat that the Overview's message box starts (there is always one waiting). */
  const [homeDraft, setHomeDraft] = useState(() => `new-${++drafts.current}`);
  // The tiles as they were left, with the focus on the tile whose tab was in front (a chat deleted meanwhile is left
  // out; its tile's next tab is in front then, and with the tile gone, the first tile has the focus).
  const [space, setSpace] = useState<Space>(() => {
    const was = fromKept(layout.tiles, 30);
    let s = mapGroups(was, (g) => ({ ...g, tabs: g.tabs.filter((t) => t.path === HOME || byId.has(t.path)) }));
    if (!s.root) {
      const first = pane([{ path: HOME }]);
      return { root: first, focus: first.id };
    }
    if (!tabsOf(s).some((t) => t.path === HOME)) {
      const first = groupsOf(s)[0];
      s = mapGroups(s, (g) => (g.id === first.id ? { ...g, tabs: [{ path: HOME }, ...g.tabs] } : g));
    }
    const front = layout.front ? groupOf(s, layout.front) : undefined;
    return { ...s, focus: front?.id || groupsOf(s)[0].id };
  });
  // The layout is kept, by chat (a new chat that isn't made yet isn't), with the tab in front of the focused tile.
  useEffect(() => {
    const named = mapGroups(space, (g) => {
      const tabs = g.tabs.flatMap((t) => (t.path === HOME ? [t] : chatOf(t.path) ? [{ path: chatOf(t.path) }] : []));
      return { ...g, tabs, active: g.active === HOME ? HOME : chatOf(g.active || "") || tabs[0]?.path || null };
    });
    const focused = groupsOf(named).find((g) => g.id === space.focus);
    saveLayout(projectId, { tiles: keptOf(named.root), front: focused?.active || HOME });
  }, [space, made]); // eslint-disable-line react-hooks/exhaustive-deps
  // (A tab whose chat is gone, deleted elsewhere, goes with it.)
  const gone = tabsOf(space)
    .filter((t) => t.path !== HOME && !t.path.startsWith("new-") && !byId.has(t.path))
    .map((t) => t.path)
    .join("|");
  useEffect(() => {
    if (gone)
      setSpace((s) => {
        const dead = new Set(gone.split("|"));
        return mapGroups(s, (g) => ({
          ...g,
          tabs: g.tabs.filter((t) => !dead.has(t.path)),
          active: dead.has(g.active || "") ? null : g.active,
        }));
      });
  }, [gone]);
  // (A pane must have a chosen tab.)
  useEffect(() => {
    if (groupsOf(space).some((g) => !g.active || !g.tabs.some((t) => t.path === g.active)))
      setSpace((s) =>
        mapGroups(s, (g) => (g.tabs.some((t) => t.path === g.active) ? g : { ...g, active: g.tabs[0]?.path ?? null })),
      );
  }, [space]);

  const openChat = useCallback(
    (chat: string) =>
      setSpace((s) => {
        const key = keyOf(chat);
        return groupOf(s, key) ? activate(s, key) : addTab(s, { path: key });
      }),
    [keyOf],
  );
  /** A chat in a tile of its own, at the right of the one it's in (or of the focused one). */
  const openBeside = (chat: string) =>
    setSpace((s) => {
      const key = keyOf(chat);
      let t = groupOf(s, key) ? s : addTab(s, { path: key });
      const g = groupOf(t, key),
        was = groupOf(s, key)?.active ?? focusedOf(s)?.active;
      if (g && canSplit(t, key, g.id)) t = moveTab(t, key, { edge: "right", of: g.id });
      // (The tile it came from shows what it showed before: the Overview, when it was opened from there.)
      if (g && was && was !== key)
        t = mapGroups(t, (x) => (x.id === g.id && x.tabs.some((tab) => tab.path === was) ? { ...x, active: was } : x));
      return activate(t, key);
    });
  /** A tab again by its key: a chat's that was closed opens, and for one that's gone the Overview shows. */
  const showTab = (key: string) =>
    setSpace((s) =>
      groupOf(s, key) ? activate(s, key) : byId.has(key) ? addTab(s, { path: key }) : activate(s, HOME),
    );
  const goHome = () => setSpace((s) => activate(s, HOME));
  const add = (group?: string) => setSpace((s) => addTab(s, { path: `new-${++drafts.current}` }, { group }));
  return {
    made,
    setMade,
    chatOf,
    keyOf,
    drafts,
    homeDraft,
    setHomeDraft,
    space,
    setSpace,
    openChat,
    openBeside,
    showTab,
    goHome,
    add,
  };
}
