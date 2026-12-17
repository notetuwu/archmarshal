// Tabs in the layout: going to one, adding one (in place of a look), taking one or all but one away.
import type { Group, Space, Tab } from "./types";
import { focusedOf, groupOf, groupsOf, mapGroups, pane } from "./tree";

/** Goes to a file's tab. `focus`: and the person is in that pane now. */
export function activate(s: Space, path: string, focus = true): Space {
  const g = groupOf(s, path);
  if (!g) return s;
  return { ...mapGroups(s, (x) => (x.id === g.id ? { ...x, active: path } : x)), focus: focus ? g.id : s.focus };
}
/** A new tab in a pane (the focused one unless said), in place of the tab that is only being looked at when the new
 *  one is a look too (`busy`: tabs not to replace, as they have unsaved changes). */
export function addTab(
  s: Space,
  tab: Tab,
  o: { group?: string; busy?: (path: string) => boolean; focus?: boolean } = {},
): Space {
  const g = groupsOf(s).find((x) => x.id === o.group) || focusedOf(s);
  if (!g) {
    const first = pane([tab]);
    return { root: first, focus: first.id };
  }
  const look = tab.preview ? g.tabs.findIndex((t) => t.preview && !o.busy?.(t.path)) : -1;
  const tabs = look >= 0 ? g.tabs.map((t, i) => (i === look ? tab : t)) : [...g.tabs, tab];
  return {
    ...mapGroups(s, (x) => (x.id === g.id ? { ...x, tabs, active: tab.path } : x)),
    focus: o.focus === false ? s.focus || g.id : g.id,
  };
}
export const without = (g: Group, path: string, backTo?: string | null): Group => {
  const i = g.tabs.findIndex((t) => t.path === path);
  if (i < 0) return g;
  const tabs = g.tabs.filter((t) => t.path !== path);
  return {
    ...g,
    tabs,
    active:
      g.active !== path
        ? g.active
        : backTo && tabs.some((t) => t.path === backTo)
          ? backTo
          : ((g.tabs[i + 1] || g.tabs[i - 1])?.path ?? null),
  };
};
/** Takes a tab away; its pane goes to the tab beside it (or to `backTo`), and goes itself when it was the last. */
export const removeTab = (s: Space, path: string, backTo?: string | null): Space =>
  mapGroups(s, (g) => without(g, path, backTo));
/** Takes away every tab of a pane but one. */
export const keepOnly = (s: Space, path: string, keep: (t: Tab) => boolean): Space =>
  mapGroups(s, (g) =>
    g.tabs.some((t) => t.path === path)
      ? { ...g, tabs: g.tabs.filter((t) => t.path === path || keep(t)), active: path }
      : g,
  );
