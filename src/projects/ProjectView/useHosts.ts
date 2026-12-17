// Where each tab of a project's page lives: an element of its own, which its tile takes in (ChatHost.tsx puts the chat
// into it); and what each chat tells the code view (what it does to a file, which file it wants shown).
import { useEffect, useMemo, useRef, useState } from "react";
import { groupsOf, tabsOf, type Space } from "../../code/space";
import { HOME, type Activity, type Opened } from "./types";

/** `homeDraft`: the key of the Overview's new chat, whose element is the Overview's. */
export function useHosts(space: Space, homeDraft: string) {
  // What each chat does to a file, and which file it wants shown: the folder's place gets the focused tile's chat's.
  const [acts, setActs] = useState<Record<string, Activity>>({});
  const [opened, setOpened] = useState<Opened | null>(null);
  const opens = useRef(0);
  const tell = useMemo(() => new Map<string, { onActivity: (a: Activity) => void; onOpen: (o: Opened) => void }>(), []);
  const told = (key: string) => {
    if (!tell.has(key))
      tell.set(key, {
        onActivity: (a) => setActs((now) => (now[key] === a ? now : { ...now, [key]: a })),
        onOpen: (o) => setOpened({ ...o, n: ++opens.current }),
      });
    return tell.get(key)!;
  };
  /** Shows a file in the code view. */
  const openFile = (file: string) => setOpened({ file, n: ++opens.current });

  // What a tab shows lives in an element of its own, which its tile takes in: so a chat moved to another tile, or
  // made from the Overview, is the same one, with what was typed and what it's writing.
  const hosts = useMemo(() => new Map<string, HTMLDivElement>(), []);
  const host = (key: string) => {
    const k = key === HOME ? homeDraft : key;
    if (!hosts.has(k)) {
      const el = document.createElement("div");
      el.className = "pj-host";
      hosts.set(k, el);
    }
    return hosts.get(k)!;
  };
  const keys = [
    homeDraft,
    ...tabsOf(space)
      .map((t) => t.path)
      .filter((k) => k !== HOME),
  ];
  useEffect(() => {
    for (const k of [...hosts.keys()])
      if (!keys.includes(k)) {
        hosts.get(k)!.remove();
        hosts.delete(k);
        tell.delete(k);
      }
  }, [keys.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps
  const inSight = (key: string) => groupsOf(space).some((g) => g.active === (key === homeDraft ? HOME : key));
  return { acts, opened, openFile, told, hosts, host, keys, inSight };
}
