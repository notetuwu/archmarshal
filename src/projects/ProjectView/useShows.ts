// What a project's page shows, with the project's own side bar: its chats, the chats beside the code, or only the
// code. Opening the project shows what Settings says (Theme → Layout), or what it was left with.
import { useCallback, useEffect, useRef, useState } from "react";
import type { Layout, ProjectShows } from "../../../shared/theme";
import { kept } from "./types";

const SHOWS: ProjectShows[] = ["chat", "both", "code"];

export function useShows(projectId: string, opens: Layout["opens"], hidden: boolean) {
  const key = `project-shows:${projectId}`;
  const first = () => {
    if (opens !== "last") return opens;
    const was = kept<ProjectShows>(key);
    return was && SHOWS.includes(was) ? was : "chat";
  };
  const [shows, setNow] = useState<ProjectShows>(first);
  const was = useRef(hidden);
  useEffect(() => {
    if (was.current && !hidden) setNow(first());
    was.current = hidden;
  }, [hidden]); // eslint-disable-line react-hooks/exhaustive-deps
  const setShows = useCallback(
    (s: ProjectShows) => {
      setNow(s);
      try {
        localStorage.setItem(key, JSON.stringify(s));
      } catch {
        /* storage blocked */
      }
    },
    [key],
  );
  return { shows, setShows };
}
