// Mail's list as it stands in Gmail: loaded for the place, the account and the search, looked at again in the
// background every minute while Mail is in view and when the portal counts more unread; the unread counts, the labels.
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../api";
import type { Label, Page, Unread } from "../types";

export function useMailList(q: string, box: string, account: string, hidden: boolean, unread: number) {
  const [list, setList] = useState<Page | null>(null);
  const [counts, setCounts] = useState<Unread>({ total: 0, by: {} });
  const [labels, setLabels] = useState<Record<string, Label[]>>({});
  const [checked, setChecked] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const turn = useRef(0),
    pages = useRef(1);

  /** The list as it stands in Gmail. `quiet`: looked at again in the background, without a spinner or a jump. */
  const load = useCallback(
    async (more = "", quiet = false) => {
      const mine = ++turn.current;
      if (!quiet) {
        setLoading(true);
        setError("");
      }
      try {
        const got = await api<Page>(
          `/api/mail?${new URLSearchParams({ q, box, account, ...(more ? { page: more } : {}) })}`,
        );
        if (mine !== turn.current) return;
        if (more) pages.current++;
        else if (!quiet) pages.current = 1;
        setList((was) => {
          if (more && was) return { ...was, threads: [...was.threads, ...got.threads], next: got.next };
          // (Looked at again with older pages already shown: what's new goes on top, the rest stays.)
          if (quiet && was && pages.current > 1) {
            const fresh = new Set(got.threads.map((t) => `${t.account}/${t.id}`));
            return {
              ...got,
              threads: [...got.threads, ...was.threads.filter((t) => !fresh.has(`${t.account}/${t.id}`))],
              next: was.next,
            };
          }
          return got;
        });
        if (got.unread) setCounts(got.unread);
        setChecked(Date.now());
      } catch (e) {
        if (mine === turn.current && !quiet) setError((e as Error).message);
      }
      if (mine === turn.current && !quiet) setLoading(false);
    },
    [q, box, account],
  );
  useEffect(() => {
    load();
  }, [load]);
  // New mail shows by itself: looked at again every minute while Mail is in view, and when the portal counts more unread.
  const loadNow = useRef(load);
  loadNow.current = load;
  useEffect(() => {
    if (hidden) return;
    const again = () => {
      if (!document.hidden) loadNow.current("", true);
    };
    const timer = setInterval(again, 60_000);
    return () => clearInterval(timer);
  }, [hidden]);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    loadNow.current("", true);
  }, [unread]);
  useEffect(() => {
    api<Record<string, Label[]>>("/api/mail/labels")
      .then(setLabels)
      .catch(() => {});
  }, []);
  return { list, setList, counts, setCounts, labels, checked, loading, error, load };
}
