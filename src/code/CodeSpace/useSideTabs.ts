// Which tab of code mode's side bar is shown (remembered), which were opened so far, and the counts on their icons.
import { useEffect, useState } from "react";
import { kept } from "../files";
import type { CodeSpaceProps } from "./common";
import { SIDE_TABS } from "./sideTabs";

export function useSideTabs(office: CodeSpaceProps["office"]) {
  // ---- The side bar's tabs: the one shown (remembered), those opened so far (they keep what's in them), their counts ----
  // (The office is a project's: a code view without one shows the files instead.)
  const sideTabs = office ? SIDE_TABS : SIDE_TABS.filter((x) => x.id !== "office");
  const [pickedTab, setSideTab] = useState(() => {
    const t = kept.get("code-side-tab", "files");
    return SIDE_TABS.some((x) => x.id === t) ? t : "files";
  });
  // (Problems is there from the start, so the count on its tab is.)
  const sideTab = sideTabs.some((x) => x.id === pickedTab) ? pickedTab : "files";
  const [sideSeen, setSideSeen] = useState<string[]>(["problems"]);
  const [badges, setBadges] = useState<Record<string, number>>({});
  useEffect(() => {
    setSideSeen((s) => (s.includes(sideTab) ? s : [...s, sideTab]));
  }, [sideTab]);
  return { sideTabs, sideTab, setSideTab, sideSeen, badges, setBadges };
}
export type SideTabsPart = ReturnType<typeof useSideTabs>;
