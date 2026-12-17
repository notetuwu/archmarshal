// The To-dos tab's reading: the folders through the server (when first shown, and again a moment after files
// change), and the open files from the editor's text as they're typed in. Gives the lists and the two ways to look again.
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { post } from "../../../api";
import { scanLine, scanText } from "../todo-scan";
import type { SideProps } from "../types";
import type { Disk, Found, Item } from "./todo-types";

export function useTodoScan({
  roots,
  editors,
  changeN,
  shown,
}: Pick<SideProps, "roots" | "editors" | "changeN" | "shown">) {
  const { t } = useTranslation("codeTools");
  const [disk, setDisk] = useState<Disk | null>(null);
  const [state, setState] = useState<{ busy: boolean; error: string }>({ busy: true, error: "" });
  /** The open files' to-dos, from the editor's text (which is kept to see when it changed). */
  const [live, setLive] = useState<Map<string, { text: string; items: Item[] }>>(new Map());
  const [allProblems, setProblems] = useState<Item[]>([]);
  const now = useRef({ roots, editors, disk, live });
  now.current = { roots, editors, disk, live };

  // ---- Reading through the folders: when the tab is first shown, and again a moment after files changed. While
  // another tab is shown it still looks, but takes its time: the count on the tab's icon is seen exactly then. ----
  const rootsKey = roots.map((r) => `${r.prefix}\n${r.path}`).join("\n\n");
  const [openKey, setOpenKey] = useState(() => (editors?.paths() ?? []).join("\n"));
  const scanN = useRef(0),
    stale = useRef(true),
    last = useRef("");
  const scan = useCallback(async () => {
    const n = ++scanN.current,
      { roots, editors } = now.current;
    stale.current = false;
    setState((s) => ({ ...s, busy: true }));
    try {
      const openNow = editors?.paths() ?? [];
      const parts = await Promise.all(
        roots.map((r) =>
          post<Found>("/api/code/x/todos", {
            root: r.path,
            open: openNow
              .filter((p) =>
                r.prefix ? p.startsWith(r.prefix) : !roots.some((x) => x.prefix && p.startsWith(x.prefix)),
              )
              .map((p) => p.slice(r.prefix.length)),
          }).then((f) => ({ r, f })),
        ),
      );
      if (n !== scanN.current) return;
      const next: Disk = { byPath: new Map(), known: new Set(), scanned: 0, more: false };
      for (const { r, f } of parts) {
        next.scanned += f.scanned;
        next.more ||= f.more;
        for (const p of f.known) next.known.add(r.prefix + p);
        for (const file of f.files) {
          const path = r.prefix + file.path,
            items: Item[] = [];
          for (const [line, src] of file.lines) {
            const x = scanLine(path, src);
            if (x) items.push({ ...x, path, line, src });
          }
          if (items.length) next.byPath.set(path, items);
        }
      }
      setDisk(next);
      setState({ busy: false, error: "" });
    } catch (e) {
      if (n === scanN.current) {
        const m = (e as Error).message || "";
        setState({
          busy: false,
          error: !m || /failed to fetch|networkerror|load failed/i.test(m) ? t("ask.noServer") : m,
        });
      }
    }
  }, []);
  useEffect(() => {
    const key = `${rootsKey}\n\n${changeN}\n\n${openKey}`;
    if (key !== last.current) {
      last.current = key;
      stale.current = true;
    }
    if (!stale.current || !rootsKey) return;
    const timer = window.setTimeout(scan, !disk ? 0 : shown ? 250 : 1500);
    return () => clearTimeout(timer);
    // (`disk` only says whether this is the first look, which doesn't wait.)
  }, [shown, rootsKey, changeN, openKey, scan]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- The open files, as they're typed in, and the language servers' problems: looked at twice a second while
  // shown, every few seconds while not (for the count on the tab) ----
  const problemsKey = useRef("");
  const look = useCallback(() => {
    const { editors, disk, live } = now.current;
    const paths = editors?.paths() ?? [];
    setOpenKey(paths.join("\n"));
    if (!editors) return;
    let next: typeof live | null = null;
    for (const path of paths) {
      if (!disk || (!disk.known.has(path) && !disk.byPath.has(path))) continue;
      const text = editors.docText(path);
      if (text == null || live.get(path)?.text === text) continue;
      next ||= new Map(live);
      next.set(path, { text, items: scanText(path, text).map((x) => ({ ...x, path })) });
    }
    for (const path of live.keys())
      if (!paths.includes(path) || (disk && !disk.known.has(path) && !disk.byPath.has(path))) {
        next ||= new Map(live);
        next.delete(path);
      }
    if (next) {
      now.current.live = next;
      setLive(next);
    }
    // (The language servers' problems have a tab of their own, Problems: none are listed here any more.)
    const list: ReturnType<typeof editors.problems> = [],
      key = list.map((p) => `${p.path}:${p.line}:${p.col}:${p.severity}:${p.message}`).join("\n");
    if (key !== problemsKey.current) {
      problemsKey.current = key;
      setProblems(
        list.map((p) => ({
          path: p.path,
          line: p.line,
          col: p.col,
          endCol: p.endCol,
          kind: p.severity === "hint" ? "info" : p.severity,
          text: p.message.split("\n")[0] + (p.source ? ` (${p.source})` : ""),
        })),
      );
    }
  }, []);
  useEffect(() => {
    look();
    const timer = window.setInterval(look, shown ? 500 : 3000);
    return () => clearInterval(timer);
  }, [shown, look, disk, editors]);
  return { disk, setDisk, state, live, allProblems, scan, look };
}
