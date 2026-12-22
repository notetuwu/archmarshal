// What a project's page tells the frame of itself: that it stands (its own side bar can take the left bar's place), and
// which of its tabs is in front, as a place to come back to (../../backForward.ts).
import { useEffect, useLayoutEffect } from "react";
import { reached } from "../../backForward";
import type { Inside } from "../inside";

export function useStands({
  id,
  hidden,
  at,
  onReady,
}: {
  id: string;
  hidden: boolean;
  at: string;
  onReady: Inside["onReady"];
}) {
  // (Before it's painted, so the two bars change places in one go.)
  useLayoutEffect(() => {
    onReady(id, true);
    return () => onReady(id, false);
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!hidden) reached({ view: { kind: "project", id }, tab: at });
  }, [hidden, id, at]);
}
