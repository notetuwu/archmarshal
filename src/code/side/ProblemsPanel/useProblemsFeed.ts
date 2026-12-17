// The Problems tab's sources: once shown, the language servers are given the folder's files (again a moment after
// files change); what they found is looked at twice a second while shown, every few seconds while not.
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../../api";
import type { LspReach, Problem } from "../../lsp";
import type { SideProps } from "../types";

export function useProblemsFeed({
  roots,
  editors,
  wake,
  changeN,
  shown,
}: Pick<SideProps, "roots" | "editors" | "wake" | "changeN" | "shown">) {
  const [list, setList] = useState<Problem[]>([]);
  const [reach, setReach] = useState<{ servers: LspReach[]; rest: { n: number; exts: string[] } }>({
    servers: [],
    rest: { n: 0, exts: [] },
  });
  /** The folder's files have been listed for the servers (the tab was shown once); `more`: not all of them. */
  const [listed, setListed] = useState<{ more: boolean } | null>(null);
  const [wanted, setWanted] = useState(false);

  // ---- Once shown, the language servers are given the folder's files (again a moment after files change) ----
  useEffect(() => {
    if (shown) {
      setWanted(true);
      if (!editors) wake?.();
    }
  }, [shown, editors, wake]);
  const rootsKey = roots.map((r) => `${r.prefix}\n${r.path}`).join("\n\n");
  const feedN = useRef(0);
  useEffect(() => {
    if (!wanted || !editors || !rootsKey) return;
    const n = ++feedN.current;
    const timer = window.setTimeout(
      async () => {
        const exts = editors.lspExts().join(",");
        const parts = await Promise.all(
          roots.map((r) =>
            api<{ files: string[]; more: boolean }>(
              `/api/code/x/problems/files?${new URLSearchParams({ root: r.path, exts })}`,
            ).then(
              (f) => ({ files: f.files.map((p) => r.prefix + p), more: f.more }),
              () => ({ files: [] as string[], more: true }),
            ),
          ),
        );
        if (n !== feedN.current) return;
        editors.lspProject(parts.flatMap((p) => p.files));
        setListed({ more: parts.some((p) => p.more) });
      },
      listed ? 1500 : 0,
    );
    return () => clearTimeout(timer);
    // (`listed` only says whether this is the first time, which doesn't wait.)
  }, [wanted, editors, rootsKey, changeN]); // eslint-disable-line react-hooks/exhaustive-deps
  // (They're let go when the view is.)
  useEffect(
    () => () => {
      editors?.lspProject(null);
    },
    [editors],
  );

  // ---- What the servers found: looked at twice a second while shown, every few seconds while not ----
  const key = useRef("");
  const look = useCallback(() => {
    if (!editors) return;
    const all = editors.problems();
    const k = all.map((p) => `${p.path}:${p.line}:${p.col}:${p.severity}:${p.source}:${p.message}`).join("\n");
    if (k !== key.current) {
      key.current = k;
      setList(all);
    }
    setReach((r) => {
      const next = editors.lspReach();
      return JSON.stringify(next) === JSON.stringify(r) ? r : next;
    });
  }, [editors]);
  useEffect(() => {
    look();
    const timer = window.setInterval(look, shown ? 500 : 3000);
    return () => clearInterval(timer);
  }, [shown, look]);
  return { list, reach, listed };
}
