// Which tab of code mode's side bar is shown (remembered), which were opened so far, and the counts on their icons.
import { useEffect, useState } from "react";
import { isPart, usePanel } from "../../term/panel";
import { kept } from "../files";
import type { CodeSpaceProps } from "./common";
import { useHiddenTabs } from "./hiddenTabs";
import { SIDE_TABS } from "./sideTabs";

export function useSideTabs(office: CodeSpaceProps["office"], inside: CodeSpaceProps["inside"]) {
  // ---- The side bar's tabs: the one shown (remembered), those opened so far (they keep what's in them), their counts ----
  // (The office is a project's: a code view without one shows the files instead.)
  // (The chats are a tab only in the project's own side bar, which remembers its tab by itself.)
  // (The problems and the to-dos are in the panel at the bottom of the window, where there is one: usePanelParts.ts.)
  const panel = usePanel().here;
  const allTabs = SIDE_TABS.filter(
    (x) => (x.id !== "office" || office) && (x.id !== "chats" || inside) && !(panel && isPart(x.id)),
  );
  // (One the person hid still comes when it's asked for by its command, for as long as it's the one shown.)
  const hidden = useHiddenTabs();
  const tabKey = inside ? "project-side-tab" : "code-side-tab",
    first = inside ? "chats" : "files";
  const [pickedTab, setSideTab] = useState(() => {
    const t = kept.get(tabKey, first);
    return SIDE_TABS.some((x) => x.id === t) ? t : first;
  });
  const sideTabs = allTabs.filter((x) => x.id === pickedTab || !hidden.includes(x.id));
  // (Problems is there from the start, so the count on its tab is.)
  const sideTab = allTabs.some((x) => x.id === pickedTab)
    ? pickedTab
    : (allTabs.find((x) => x.id === first && !hidden.includes(first)) ?? allTabs.find((x) => !hidden.includes(x.id)))
        ?.id || first;
  const [sideSeen, setSideSeen] = useState<string[]>(["problems"]);
  const [badges, setBadges] = useState<Record<string, number>>({});
  useEffect(() => {
    setSideSeen((s) => (s.includes(sideTab) ? s : [...s, sideTab]));
  }, [sideTab]);
  return { tabKey, allTabs, sideTabs, sideTab, setSideTab, sideSeen, setSideSeen, badges, setBadges };
}
export type SideTabsPart = ReturnType<typeof useSideTabs>;
