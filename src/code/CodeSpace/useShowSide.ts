// Showing a tab of code mode's side bar, or a part of the panel at the bottom of the window (usePanelParts.ts), with
// the keyboard in its first field.
import { isPart, togglePanel } from "../../term/panel";
import { kept } from "../files";
import { SIDE_TABS } from "./sideTabs";
import type { WithCtx } from "./stages";

export function useShowSide({ partEl, setRailed, setSideTab, tabKey, rootEl, allTabs }: WithCtx) {
  const showSide = (id: string) => {
    const below = partEl && isPart(id) ? partEl[id] : null;
    if (below && isPart(id)) {
      if (!togglePanel(id)) return;
    } else {
      setRailed(false);
      setSideTab(id);
      kept.set(tabKey, id);
    }
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const at = below || rootEl.current?.querySelector(`.cs-pane[data-tab="${id}"]`);
        const f = at?.querySelector<HTMLElement>(":is(input, textarea)");
        f?.focus();
        (f as HTMLInputElement | null)?.select?.();
      }),
    );
  };
  /** The tabs there are, in the side bar or in the panel (each has a command). */
  const shownTabs = SIDE_TABS.filter((x) => allTabs.includes(x) || (partEl && isPart(x.id)));
  return { showSide, shownTabs };
}
