// What shows first, and going to a place by the address: a chat or an app is looked up before it's shown, with
// "Opening…" in its place meanwhile; one that's gone gives a new chat and a line saying why.
import { useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { AppInfo, SettingsView } from "../../shared/types";
import { api } from "../api";
import { trailMoved } from "../backForward";
import { aiOn, aiPlace, noteAi } from "../side";
import { opening, placeOf, type Opening } from "../start";
import type { View } from "./types";

export function useStart({
  apps,
  appsIn,
  openProject,
  goRef,
  setView,
  openAppRef,
  setSettings,
  setLocked,
}: {
  apps: AppInfo[];
  appsIn: boolean;
  openProject: (id: string, chat?: string, file?: string) => void;
  goRef: MutableRefObject<(v: View) => void>;
  setView: Dispatch<SetStateAction<View>>;
  openAppRef: MutableRefObject<(id: string, target?: unknown) => void>;
  setSettings: (s: SettingsView) => void;
  setLocked: (on: boolean) => void;
}) {
  // What shows first (src/start.ts: the address, else this tab's own memory on a reload, else Settings → When it
  // opens). A chat or an app is looked up before it's shown, with "Opening…" in its place meanwhile, so a new chat never
  // shows first and then jumps; one that's gone gives a new chat and a line saying why.
  const [waiting, setWaiting] = useState<Opening | null>(null);
  const [startNote, setStartNote] = useState<Opening | null>(null);
  const begun = useRef(false);
  const instead = (o: Opening) => {
    setWaiting(null);
    goRef.current({ kind: "chat", id: null });
    // (Its words are of a new chat, which there is none of without AI.)
    if (!aiOn()) return;
    setStartNote(o);
    setTimeout(() => setStartNote(null), 9000);
  };
  const arrive = (o: Opening) => {
    const v = o.view;
    begun.current = true;
    if (!aiOn() && aiPlace(v)) return goRef.current(v);
    if (v.kind === "project") {
      openProject(v.id);
      // (It shows "Opening the project…" until the list has it; one that's gone isn't waited for.)
      fetch(`/api/projects/${encodeURIComponent(v.id)}`).then(
        (r) => {
          if (r.status === 404) instead(o);
        },
        () => {},
      );
    } else if ((v.kind === "chat" && v.id) || v.kind === "app" || v.kind === "mail" || v.kind === "drive") {
      setWaiting(o);
      setView(v);
    } else goRef.current(v);
  };
  const arriveRef = useRef(arrive);
  arriveRef.current = arrive;
  // A chat: shown where it belongs (its project, with its other chats).
  useEffect(() => {
    const v = waiting?.view;
    if (v?.kind !== "chat" || !v.id) return;
    let on = true;
    fetch(`/api/chats/${encodeURIComponent(v.id)}`).then(
      async (r) => {
        if (!on) return;
        if (r.status === 404) return instead(waiting!);
        const c = r.ok ? ((await r.json().catch(() => null)) as { project?: string } | null) : null;
        setWaiting(null);
        if (c?.project) {
          const project = c.project;
          openProject(project, v.id!);
          fetch(`/api/projects/${encodeURIComponent(project)}`).then(
            (p) => {
              if (p.status === 404) goRef.current({ kind: "chat", id: v.id });
            },
            () => {},
          );
        } else goRef.current({ kind: "chat", id: v.id });
      },
      () => {
        if (on) {
          setWaiting(null);
          goRef.current({ kind: "chat", id: v.id });
        }
      },
    );
    return () => {
      on = false;
    };
  }, [waiting]); // eslint-disable-line react-hooks/exhaustive-deps
  // An app (Mail too): once the apps are listed.
  useEffect(() => {
    const v = waiting?.view;
    if (!appsIn || (v?.kind !== "app" && v?.kind !== "mail" && v?.kind !== "drive")) return;
    const id = v.kind === "mail" ? "mail" : v.kind === "drive" ? "drive" : v.id,
      app = apps.find((a) => a.id === id);
    if (!app || !app.enabled || (id === "mail" && !app.running)) return instead(waiting!);
    setWaiting(null);
    openAppRef.current(id);
  }, [waiting, appsIn]); // eslint-disable-line react-hooks/exhaustive-deps
  // Somebody changes the address of an open tab (or follows a link to a place in it): it goes there.
  useEffect(() => {
    const on = () => {
      if (trailMoved()) return;
      const v = placeOf(location.hash);
      if (v) arriveRef.current({ view: v, from: "address" });
    };
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  // The settings first: then what shows first (or, from another device that isn't paired, pairing).
  useEffect(() => {
    api<SettingsView>("/api/settings").then(
      (s) => {
        noteAi(s.side?.ai !== false);
        setSettings(s);
        if (!begun.current) arriveRef.current(opening(s.start));
      },
      () => {
        if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) setLocked(true);
      },
    );
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return { waiting, startNote, begun };
}
