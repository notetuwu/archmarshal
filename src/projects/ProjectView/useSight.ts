// When each chat of a project was last in sight (the Overview's "Pick up where you left off"), and when the person last
// left the page: what's new is counted from these. Both are kept with the project's layout (keep.ts).
import { useEffect, useRef, useState } from "react";
import type { ProjectLayout } from "../../../shared/projects";
import { groupsOf, type Space } from "../../code/space";
import { flushLayout, saveLayout } from "../keep";
import { HOME } from "./types";

/** `sight`: the chats in front in a tile now (none while the page is hidden). */
export function useSight({
  projectId,
  layout,
  hidden,
  space,
  chatOf,
}: {
  projectId: string;
  layout: ProjectLayout;
  hidden: boolean;
  space: Space;
  chatOf: (key: string) => string;
}) {
  // When each chat was last in sight (the Overview's "Pick up where you left off"): stamped as it comes into sight and
  // as it goes (another tab, another page, the page hidden or gone). Leaving the page is stamped too: what happened
  // since is counted from it.
  const [seenAt, setSeenAt] = useState<Record<string, number>>(() => layout.opened || {});
  const [leftAt, setLeftAt] = useState(layout.left);
  const sight = hidden
    ? []
    : [
        ...new Set(
          groupsOf(space)
            .map((g) => (g.active && g.active !== HOME ? chatOf(g.active) : ""))
            .filter(Boolean),
        ),
      ].sort();
  const sightKey = sight.join("|"),
    sightNow = useRef<string[]>([]),
    lastLeft = useRef(layout.left),
    hiddenNow = useRef(hidden);
  hiddenNow.current = hidden;
  useEffect(() => {
    const now = Date.now(),
      stamp = [...new Set([...sightNow.current, ...sight])];
    sightNow.current = sight;
    if (!stamp.length) return;
    const add = Object.fromEntries(stamp.map((id) => [id, now]));
    setSeenAt((s) => ({ ...s, ...add }));
    saveLayout(projectId, { opened: add });
  }, [sightKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!hidden) {
      setLeftAt(lastLeft.current);
      return;
    }
    lastLeft.current = Date.now();
    saveLayout(projectId, { left: lastLeft.current });
    flushLayout(projectId);
  }, [hidden, projectId]);
  return { seenAt, leftAt, sight, sightNow, hiddenNow };
}
