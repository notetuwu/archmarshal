// The terminal drawer kept in step with the server (Drawer.tsx): the sessions running when it's first opened (or one
// started), sessions opened elsewhere joining as tabs, and a saved terminal the sidebar asked for brought to the front.
import { useEffect, useRef } from "react";
import type { ShellInfo, TermInfo } from "../../../shared/term";
import { api } from "../../api";
import { ordered, stored, tabOf } from "./store";
import type { Tabs } from "./useTabs";

export function useDrawerSync({
  d,
  open,
  folder,
  focus,
  sessions,
  setShells,
}: {
  d: Tabs;
  open: boolean;
  folder: string;
  focus: { id: string; n: number } | null;
  sessions: TermInfo[];
  setShells: (s: ShellInfo[]) => void;
}) {
  const { setTabs, setPanes, setSide, tabsRef, panesRef, closed, renaming, show, spawn } = d;
  const opened = useRef(false);

  // The first time it's opened: the sessions that are running (from before a reload, say), and — when there are none
  // — one with the remembered shell.
  useEffect(() => {
    if (!open || opened.current) return;
    opened.current = true;
    (async () => {
      try {
        const [{ sessions }, { shells: found }] = await Promise.all([
          api<{ sessions: TermInfo[] }>("/api/term"),
          api<{ shells: ShellInfo[] }>("/api/term/shells"),
        ]);
        setShells(found);
        if (sessions.length) {
          const list = ordered(sessions.map(tabOf));
          setTabs(list);
          setPanes([list[list.length - 1].id]);
          setSide(0);
          return;
        }
        const byFolder = stored("term-shells", {} as Record<string, string>),
          last = stored("term-shell", "");
        const id = byFolder[folder] || last || found[0]?.id;
        if (id) void spawn({ shell: id });
      } catch {
        /* the note would say it; nothing else to do */
      }
    })();
  }, [open, folder]);

  // A session opened elsewhere (a chat opened it, or ran a command in a new one): its tab joins the others, behind the
  // one in front; nothing comes to the front by itself. The ones there take their names and chat marks as they are now.
  useEffect(() => {
    if (!opened.current) return;
    const fresh = sessions.filter(
      (s) => s.alive && !closed.current.has(s.id) && !tabsRef.current.some((t) => t.id === s.id),
    );
    setTabs((ts) => {
      const now = ts.map((t) => {
        const s = sessions.find((x) => x.id === t.id);
        if (!s || renaming?.id === t.id) return t;
        const n = tabOf(s);
        return n.title === t.title && JSON.stringify(n.chat) === JSON.stringify(t.chat)
          ? t
          : { ...t, title: n.title, chat: n.chat };
      });
      const add = fresh.filter((s) => !ts.some((t) => t.id === s.id)).map(tabOf);
      return add.length || now.some((t, i) => t !== ts[i]) ? [...now, ...add] : ts;
    });
    if (fresh.length && !panesRef.current.length) {
      setPanes([fresh[0].id]);
      setSide(0);
    }
  }, [sessions]);

  // A saved terminal asked for from the sidebar: its session brought to the front, or started.
  useEffect(() => {
    if (!focus) return;
    const there = tabsRef.current.find((t) => t.savedId === focus.id);
    if (there) show(there.id);
    else void spawn({ savedId: focus.id });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.n]);
}
