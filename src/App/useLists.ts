// What every view shares from the server: the chats, the models and the apps, each read again when asked, and
// looked at again now and then.
import { useCallback, useEffect, useRef, useState } from "react";
import type { AppInfo, ChatSummary, ModelList } from "../../shared/types";
import { api } from "../api";
import { aiOn } from "../side";

export function useLists() {
  const [models, setModels] = useState<ModelList>({ models: [], sources: [] });
  const [apps, setApps] = useState<AppInfo[]>([]);
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const refreshChats = useCallback(
    () =>
      api<ChatSummary[]>("/api/chats")
        .then(setChats)
        .catch(() => {}),
    [],
  );
  const noModels = useRef(true);
  const refreshModels = useCallback(
    () =>
      api<ModelList>("/api/models")
        .then((m) => {
          noModels.current = !m.models.length;
          setModels(m);
        })
        .catch(() => {}),
    [],
  );
  /** Until when the apps are asked about every second: while one that the portal starts isn't answering yet. */
  const waitingForApps = useRef(Date.now() + 90_000);
  /** The addresses of the apps the portal starts itself (null: the settings aren't read yet). */
  const startable = useRef<string[] | null>(null);
  const [appsIn, setAppsIn] = useState(false);
  const refreshApps = useCallback(
    () =>
      api<AppInfo[]>("/api/apps")
        .then((list) => {
          // (All that should be up are: back to looking now and then.)
          if (startable.current && !list.some((a) => a.enabled && !a.running && startable.current!.includes(a.url)))
            waitingForApps.current = 0;
          setApps(list);
          setAppsIn(true);
        })
        .catch(() => {}),
    [],
  );
  useEffect(() => {
    refreshChats();
    refreshModels();
    refreshApps();
    // Whether an app is running shows in the sidebar: looked at again now and then, and every second while one that
    // starts with the portal isn't up yet (the first minutes after the page opens, or after Start).
    let last = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - last >= (waitingForApps.current > Date.now() ? 1000 : 15000)) {
        last = Date.now();
        refreshApps();
      }
    }, 500);
    // No models yet (Ollama was still starting when the page opened, or the server was): looked for again until there are.
    const again = setInterval(() => {
      if (noModels.current && aiOn()) refreshModels();
    }, 4000);
    return () => {
      clearInterval(timer);
      clearInterval(again);
    };
  }, [refreshChats, refreshModels, refreshApps]);
  return { models, apps, chats, appsIn, refreshChats, refreshModels, refreshApps, waitingForApps, startable };
}
