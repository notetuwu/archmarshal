// The Search tab's searching: a moment after what's asked changed (at once after Enter, a switch or replacing), while
// the tab is shown; a search still under way is dropped for the newer one, and the server is told. The open files
// are sent as the editor has them.
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { collator } from "../../../i18n/format";
import type { Ask, Found } from "../search-core";
import type { SideProps } from "../types";
import { newId, send, type Result } from "./search-shared";

export function useSearch({
  shown,
  roots,
  editors,
  changeN,
  badge,
  ask,
  wrong,
  include,
  exclude,
}: Pick<SideProps, "shown" | "roots" | "editors" | "changeN" | "badge"> & {
  ask: Ask;
  wrong: string | null;
  include: string;
  exclude: string;
}) {
  const { t } = useTranslation("codeTools");
  const query = ask.query;
  const [found, setFound] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [again, setAgain] = useState(0);
  /** The next search starts at once (Enter, a switch, after replacing) instead of a moment after the last key. */
  const atOnce = useRef(false);
  const seen = useRef("");
  const now = useRef({ roots, editors });
  now.current = { roots, editors };
  const rootKey = roots.map((r) => `${r.path}\n${r.prefix}`).join("\n");
  const searchNow = useCallback(() => {
    atOnce.current = true;
    setAgain((n) => n + 1);
  }, []);

  // ---- Searching: a moment after what's asked changed, while the tab is shown ----
  useEffect(() => {
    if (!shown) {
      setBusy(false);
      return;
    }
    const { roots, editors } = now.current;
    if (!query || wrong || !roots.length) {
      setFound(null);
      setBusy(false);
      setError("");
      return;
    }
    const ctl = new AbortController(),
      id = newId();
    let sent = false;
    const timer = window.setTimeout(
      async () => {
        setBusy(true);
        // The open files as the editor has them (not a commit's file or a page: those aren't files of the folder).
        const texts: { root: number; path: string; text: string }[] = [];
        let room = 6e6;
        for (const p of editors?.paths() || []) {
          if (p.startsWith("git:") || p.startsWith("web:")) continue;
          let r = roots.findIndex((x) => x.prefix && p.startsWith(x.prefix));
          if (r < 0) r = roots.findIndex((x) => !x.prefix);
          const text = r < 0 ? null : editors!.docText(p);
          if (text == null || text.length > room) continue;
          room -= text.length;
          texts.push({ root: r, path: p.slice(roots[r].prefix.length), text });
        }
        // Looking again because files changed (or it was asked for): the server lists the files anew.
        const fresh = seen.current !== `${changeN} ${again}`;
        seen.current = `${changeN} ${again}`;
        try {
          sent = true;
          const res = await send(
            "/api/code/x/search",
            { id, roots: roots.map((r) => r.path), ...ask, include, exclude, open: texts, fresh },
            ctl.signal,
          );
          const data = (await res.json().catch(() => null)) as (Found & { error?: string }) | null;
          if (ctl.signal.aborted || data?.cancelled) return;
          if (!res.ok || !data) throw new Error(data?.error || t("search.failed"));
          setFound({
            groups: data.files
              .map((f) => ({
                key: (roots[f.root]?.prefix || "") + f.path,
                root: roots[f.root]?.path || "",
                rel: f.path,
                matches: f.matches,
              }))
              .sort((x, y) => (x.root === y.root ? collator().compare(x.rel, y.rel) : 0)),
            count: data.count,
            more: data.more,
            looked: data.looked,
            query,
          });
          setError("");
        } catch (e) {
          if (ctl.signal.aborted) return;
          setFound(null);
          setError(e instanceof TypeError ? t("search.noServer") : (e as Error).message);
        } finally {
          sent = false;
          if (!ctl.signal.aborted) setBusy(false);
        }
      },
      atOnce.current ? 0 : 280,
    );
    atOnce.current = false;
    return () => {
      clearTimeout(timer);
      ctl.abort();
      // (The server doesn't see that nobody waits anymore: it's told.)
      if (sent) send("/api/code/x/search/cancel", { id }).catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, ask, wrong, include, exclude, rootKey, changeN, again]);

  useEffect(() => {
    badge(found?.count || null);
  }, [found, badge]);

  return { found, busy, error, searchNow, atOnce };
}
