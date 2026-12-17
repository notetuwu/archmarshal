// The terminal drawer's tabs (Drawer.tsx): which there are, which show (one, or two side by side) and which is in
// front, and what's done to them: started, brought to the front, split, closed, renamed.
import { useRef, useState } from "react";
import type { TermInfo } from "../../../shared/term";
import { api, post } from "../../api";
import type { Tab } from "../types";
import { keepOrder, stored, tabOf } from "./store";

/** `folder`: the one a new terminal starts in. */
export function useTabs(folder: string) {
  const [tabs, setTabs] = useState<Tab[]>([]);
  /** What the body shows: one terminal, or two side by side (split); `side` is the one in front of the two. */
  const [panes, setPanes] = useState<string[]>([]);
  const [side, setSide] = useState(0);
  const [renaming, setRenaming] = useState<{ id: string; text: string } | null>(null);
  const [note, setNote] = useState("");
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const panesRef = useRef(panes);
  panesRef.current = panes;
  const sideRef = useRef(side);
  sideRef.current = side;
  const noteTimer = useRef(0);

  const active = panes[side] || "";
  const complain = (e: unknown) => {
    setNote((e as Error).message);
    clearTimeout(noteTimer.current);
    noteTimer.current = window.setTimeout(() => setNote(""), 8000);
  };
  /** Brings a tab to the front: the side it's on when split, else in place of the one in front. */
  const show = (id: string) => {
    const at = panesRef.current.indexOf(id);
    if (at >= 0) {
      setSide(at);
      return;
    }
    setPanes((p) => {
      if (!p.length) return [id];
      const n = [...p];
      n[sideRef.current] = id;
      return n;
    });
  };

  /** Start a session: from a saved terminal (`savedId`), from a shell (`shell`), in a folder (given, or the one in
   *  use). `replaceId`: the tab this one takes the place of (starting a gone one again). `beside`: split, next to the
   *  one in front. */
  const spawn = async (
    def: { savedId?: string; shell?: string; folder?: string },
    remember = false,
    replaceId?: string,
    beside = false,
  ) => {
    const body: { savedId?: string; shell?: string; folder?: string } = { ...def };
    if (!body.savedId && body.folder === undefined && folder) body.folder = folder;
    try {
      const { session } = await post<{ session: TermInfo }>("/api/term", body);
      if (remember && def.shell) {
        const byFolder = stored("term-shells", {} as Record<string, string>);
        byFolder[folder] = def.shell;
        localStorage.setItem("term-shells", JSON.stringify(byFolder));
        localStorage.setItem("term-shell", def.shell);
      }
      setTabs((ts) => {
        const tab = tabOf(session),
          at = replaceId ? ts.findIndex((x) => x.id === replaceId) : -1;
        const rest = ts.filter((x) => x.id !== replaceId && x.id !== session.id);
        const next = at >= 0 ? [...rest.slice(0, at), tab, ...rest.slice(at)] : [...rest, tab];
        keepOrder(next);
        return next;
      });
      if (replaceId && panesRef.current.includes(replaceId))
        setPanes((p) => p.map((x) => (x === replaceId ? session.id : x)));
      else if (beside && panesRef.current.length) {
        setPanes((p) => [p[sideRef.current] || p[0], session.id]);
        setSide(1);
      } else show(session.id);
      setNote("");
    } catch (e) {
      complain(e);
    }
  };
  /** Split: a new terminal beside the one in front, of its shell and in its folder (or join the two back). */
  const split = () => {
    if (panesRef.current.length > 1) {
      setPanes((p) => [p[sideRef.current]]);
      setSide(0);
      return;
    }
    const now = tabsRef.current.find((x) => x.id === panesRef.current[0]);
    void spawn(now && now.kind === "local" ? { shell: now.shell, folder: now.folder } : {}, false, undefined, true);
  };

  /** Tabs closed here, so a look at the sessions taken just before the close doesn't bring one back. */
  const closed = useRef(new Set<string>());
  const close = (t: Tab) => {
    closed.current.add(t.id);
    const all = tabsRef.current,
      rest = all.filter((x) => x.id !== t.id);
    setTabs(rest);
    const p = panesRef.current;
    if (p.includes(t.id)) {
      const left = p.filter((x) => x !== t.id);
      if (left.length) {
        setPanes(left);
        setSide(0);
      } else {
        const near = rest[Math.max(0, all.findIndex((x) => x.id === t.id) - 1)];
        setPanes(near ? [near.id] : []);
        setSide(0);
      }
    }
    api(`/api/term/${t.id}`, { method: "DELETE" }).catch(() => {});
  };
  const rename = async (id: string, text: string) => {
    setRenaming(null);
    const title = text.trim(),
      was = tabsRef.current.find((x) => x.id === id);
    if (!title || !was || title === was.title) return;
    setTabs((ts) => ts.map((x) => (x.id === id ? { ...x, title } : x)));
    try {
      await api(`/api/term/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title }),
      });
    } catch (e) {
      setTabs((ts) => ts.map((x) => (x.id === id ? { ...x, title: was.title } : x)));
      complain(e);
    }
  };

  return {
    tabs,
    setTabs,
    panes,
    setPanes,
    side,
    setSide,
    renaming,
    setRenaming,
    note,
    setNote,
    tabsRef,
    panesRef,
    sideRef,
    closed,
    active,
    complain,
    show,
    spawn,
    split,
    close,
    rename,
  };
}

/** The drawer's tabs and what can be done to them. */
export type Tabs = ReturnType<typeof useTabs>;
