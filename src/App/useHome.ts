// Without AI (Settings → Features, ../side.ts) there's no chat to fall back to: what stands in for it is the app that's
// set to start with, else the first app added, else Drive. Here too: leaving a chat or project when AI is switched off.
import { useEffect, type MutableRefObject } from "react";
import type { AppInfo, SettingsView } from "../../shared/types";
import { hasPage } from "../Sidebar/parts";
import { aiPlace } from "../side";
import type { View } from "./types";

export function homeApp(settings: SettingsView | null, apps: AppInfo[]) {
  const there = apps.filter(hasPage),
    asked = settings?.start.app;
  return (there.find((a) => a.id === asked) || there.find((a) => !a.builtIn))?.id || "drive";
}

export function useHome({
  ai,
  view,
  waiting,
  appsIn,
  begun,
  goHome,
}: {
  ai: boolean;
  view: View;
  waiting: boolean;
  appsIn: boolean;
  begun: MutableRefObject<boolean>;
  goHome: () => void;
}) {
  useEffect(() => {
    if (!ai && begun.current && !waiting && appsIn && aiPlace(view)) goHome();
  }, [ai, view, waiting, appsIn]); // eslint-disable-line react-hooks/exhaustive-deps
}
