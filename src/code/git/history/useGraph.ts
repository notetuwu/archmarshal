// The graph's commits: read from the start (a new folder, the other branches' switch, a branch or tag moved) and page
// by page as the end of the list comes into view; which commit is unfolded with its files; finding the current
// commit, and a commit asked for elsewhere (a click on a line's blame note), which is scrolled to and lit up.
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import { freshLanes, layout, type Lanes, type Row } from "../../git-graph";
import { commitWanted, onGitPrefs } from "../../git-prefs";
import { gitFiles, gitGraph, type GitCommitFiles, type GraphCommit } from "../../git-types";
import { PAGE } from "./common";

export function useGraph(
  root: string,
  all: boolean,
  /** Changes whenever a branch or tag moved: read again. */
  sig: unknown,
  locate: MutableRefObject<(() => void) | null>,
  again: MutableRefObject<(() => void) | null>,
) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const [more, setMore] = useState(false);
  const [reading, setReading] = useState(false);
  const [flow, setFlow] = useState<{ in: Set<string>; out: Set<string> }>({ in: new Set(), out: new Set() });
  const [open, setOpen] = useState("");
  const [info, setInfo] = useState<GitCommitFiles | null>(null);
  const [flash, setFlash] = useState("");
  const lanes = useRef<Lanes>(freshLanes()),
    seq = useRef(0),
    list = useRef<HTMLDivElement>(null),
    end = useRef<HTMLDivElement>(null);
  const st = useRef({ rows, more, reading });
  st.current = { rows, more, reading };

  /** Reads the history from the start (a new folder, the other branches' switch, a branch or tag moved). */
  const load = useCallback(() => {
    const mine = ++seq.current;
    setError("");
    setReading(true);
    gitGraph(root, all, 0, PAGE)
      .then((g) => {
        if (mine !== seq.current) return;
        const l = layout(g.commits, freshLanes());
        lanes.current = l.lanes;
        setRows(l.rows);
        setMore(g.more);
        setFlow({ in: new Set(g.incoming || []), out: new Set(g.outgoing || []) });
      })
      .catch((e) => {
        if (mine === seq.current) {
          setRows(null);
          setError((e as Error).message);
        }
      })
      .finally(() => {
        if (mine === seq.current) setReading(false);
      });
  }, [root, all]);
  useEffect(() => {
    setRows(null);
    setOpen("");
    setInfo(null);
  }, [root, all]);
  useEffect(load, [load, sig]);
  again.current = load;

  /** The next page, after what's there. */
  const older = useCallback(async () => {
    const { rows: have, more: m, reading: r } = st.current;
    if (!have || !m || r) return false;
    const mine = seq.current;
    setReading(true);
    try {
      const g = await gitGraph(root, all, have.length, PAGE);
      if (mine !== seq.current) return false;
      const l = layout(g.commits, lanes.current);
      lanes.current = l.lanes;
      st.current = { rows: [...have, ...l.rows], more: g.more, reading: false };
      setRows(st.current.rows);
      setMore(g.more);
      return true;
    } catch {
      return false;
    } finally {
      if (mine === seq.current) setReading(false);
    }
  }, [root, all]);
  // Read on as the end of the list comes into view.
  useEffect(() => {
    const el = end.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (e) => {
        if (e.some((x) => x.isIntersecting)) void older();
      },
      { rootMargin: "300px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [older, rows, more]);

  locate.current = async () => {
    for (let n = 0; n < 40; n++) {
      const i = st.current.rows?.findIndex((r) => r.c.head) ?? -1;
      if (i >= 0) {
        const id = st.current.rows![i].c.id;
        requestAnimationFrame(() => {
          list.current?.querySelector(`[data-id="${id}"]`)?.scrollIntoView({ block: "center" });
        });
        setFlash(id);
        window.setTimeout(() => setFlash((f) => (f === id ? "" : f)), 1600);
        return;
      }
      if (!(await older())) return;
    }
  };

  const unfold = (c: GraphCommit, keep = false) => {
    if (open === c.id) {
      if (!keep) setOpen("");
      return;
    }
    setOpen(c.id);
    setInfo(null);
    gitFiles(root, c.id)
      .then((i) => setInfo((was) => (was?.id === c.id ? was : i)))
      .catch(() => setOpen(""));
  };
  /** Goes to a commit asked for (read on page by page until it's there), unfolds it and points at it. */
  const goTo = useRef<(id: string) => Promise<boolean>>(async () => false);
  goTo.current = async (id: string) => {
    for (let n = 0; n < 40; n++) {
      const row = st.current.rows?.find((r) => r.c.id === id);
      if (row) {
        unfold(row.c, true);
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            list.current?.querySelector(`[data-id="${id}"]`)?.scrollIntoView({ block: "center" });
          }),
        );
        setFlash(id);
        window.setTimeout(() => setFlash((f) => (f === id ? "" : f)), 1600);
        return true;
      }
      if (!st.current.rows || !(await older())) return false;
    }
    return false;
  };
  const wantedNow = useCallback(() => {
    const w = commitWanted();
    if (!w || w.done || w.root !== root || Date.now() - w.at > 5000 || !st.current.rows) return;
    w.done = true;
    void goTo.current(w.id);
  }, [root]);
  useEffect(() => onGitPrefs(wantedNow), [wantedNow]);
  // (Asked before the history was read, or while it was folded: as soon as it's there.)
  useEffect(() => {
    if (rows) wantedNow();
  }, [rows, wantedNow]);
  return { rows, error, more, reading, flow, open, info, flash, list, end, older, unfold };
}
