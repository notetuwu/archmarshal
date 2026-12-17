// What each chat of a project is doing (runs.ts's Projects), its loop counted in: one that keeps going is at work
// between its turns too. With whether a chat works now.
import { useContext, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { loopRun, useLoops } from "../../loop/loop";
import { Projects } from "../runs";

export function useRuns() {
  const { i18n: lang } = useTranslation("projects");
  const { runs: said, refresh } = useContext(Projects);
  // (What a chat is doing, its loop counted in: one that keeps going is at work between its turns too.)
  const loops = useLoops();
  const runs = useMemo(() => {
    const all = { ...said };
    for (const [id, l] of Object.entries(loops)) {
      const r = loopRun(id, said[id], l);
      if (r) all[id] = r;
    }
    return all;
  }, [said, loops, lang.language]); // eslint-disable-line react-hooks/exhaustive-deps
  const working = (id?: string) => {
    const s = id ? runs[id]?.state : undefined;
    return s === "working" || s === "waiting";
  };
  return { said, refresh, loops, runs, working };
}
