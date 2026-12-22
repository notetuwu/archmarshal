// What a code view puts in the panel at the bottom of the window (../../term/panel.ts): its problems and its to-dos,
// each drawn into an element of its own that the panel shows while this view is the one in front, so what's in them
// (a filter, what's folded) stays as they come and go.
import { useEffect, useLayoutEffect, useState } from "react";
import { givePanel, leavePanel, PANEL_PARTS, tabShown, usePanel, type PanelPart } from "../../term/panel";
import { SIDE_TABS } from "./sideTabs";
import type { CodeState } from "./state";
import type { SideTabsPart } from "./useSideTabs";
import type { WidthsPart } from "./useWidths";

function element(id: string) {
  const el = document.createElement("div");
  el.className = "cs-pane";
  el.dataset.tab = id;
  return el;
}

export function usePanelParts(c: CodeState & WidthsPart & SideTabsPart) {
  const { folder, rootW, sideShown, badges, setSideSeen, t, withKey } = c;
  const panel = usePanel();
  const [me] = useState(() => ({}));
  const [els] = useState<Record<PanelPart, HTMLElement>>(() => ({
    problems: element("problems"),
    todos: element("todos"),
  }));
  // (A view that's hidden has no width.)
  const front = panel.here && !!folder && rootW > 0;
  const shown = front && panel.open ? tabShown(panel) : "terminal";
  useLayoutEffect(() => {
    if (!front) return;
    const parts = PANEL_PARTS.map((id) => {
      const tab = SIDE_TABS.find((x) => x.id === id)!;
      return { id, name: t(tab.name), tip: withKey(t(tab.name), tab.command), badge: badges[id] || 0, el: els[id] };
    });
    givePanel(me, { left: sideShown, parts });
  }, [front, sideShown, badges.problems, badges.todos, t]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => (front ? () => leavePanel(me) : undefined), [front, me]);
  useEffect(() => {
    if (shown !== "terminal") setSideSeen((s) => (s.includes(shown) ? s : [...s, shown]));
  }, [shown, setSideSeen]);
  return {
    /** Where a part is drawn; none on a page without a panel (it's in the side bar then). */
    partEl: panel.here ? els : null,
    partShown: shown,
  };
}
export type PanelPartsPart = ReturnType<typeof usePanelParts>;
