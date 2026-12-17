// Review changes: a model reads what a commit would take and lists what looks wrong (server/code/gitdo/: review).
// Started, stopped and closed here; what it found is drawn by Review.tsx.
import { useEffect, useRef, useState } from "react";
import { gitReview, type GitStatus } from "../git-types";
import { gitPrefs } from "../git-prefs";
import type { Rev } from "./common";

export function useReview(root: string, st: GitStatus) {
  const [rev, setRev] = useState<Rev | null>(null);
  const revCtl = useRef<AbortController | null>(null);
  useEffect(() => {
    revCtl.current?.abort();
    revCtl.current = null;
    setRev(null);
  }, [root]);
  useEffect(() => () => revCtl.current?.abort(), []);
  const reviewIt = async () => {
    if (rev?.working) {
      revCtl.current?.abort();
      return;
    }
    const ctl = new AbortController(),
      staged = st.staged.length > 0;
    revCtl.current = ctl;
    setRev({ working: true, staged });
    try {
      const r = await gitReview(root, gitPrefs().reviewModel, ctl.signal);
      if (revCtl.current === ctl) setRev({ working: false, staged: r.staged, r });
    } catch (e) {
      if (revCtl.current === ctl)
        setRev(
          ctl.signal.aborted
            ? { working: false, staged, stopped: true }
            : { working: false, staged, error: (e as Error).message },
        );
    }
  };
  const closeReview = () => {
    revCtl.current?.abort();
    revCtl.current = null;
    setRev(null);
  };
  return { rev, reviewIt, closeReview };
}
