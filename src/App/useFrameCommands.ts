// The frame's commands (commands/; Ctrl+Shift+P lists them). A code view's own come first where it's shown: Ctrl+B
// there folds its files, and elsewhere the left bar. Also what the trail (backForward.ts) shows a place with.
import { askWindow, ownWindow } from "./TopBar/host";
import { api, post } from "../api";
import { useCommands } from "../commands";
import { goBack, goForward, setVisit } from "../backForward";
import { projectBefore } from "../projects/openOnes";
import type { AppInfo } from "../../shared/types";
import type { SettingsAt } from "../Settings";
import type { useAppFrames } from "./useAppFrames";
import type { useProjectSlots } from "./useProjectSlots";
import type { View } from "./types";

export function useFrameCommands({
  ai,
  view,
  go,
  apps,
  frames,
  projects,
  phone,
  toggleNarrow,
  toggleTerm,
  openSettings,
}: {
  ai: boolean;
  view: View;
  go: (v: View) => void;
  apps: AppInfo[];
  frames: ReturnType<typeof useAppFrames>;
  projects: ReturnType<typeof useProjectSlots>;
  phone: boolean;
  toggleNarrow: () => void;
  toggleTerm: () => void;
  openSettings: (at?: SettingsAt) => void;
}) {
  setVisit(({ view: v, tab }) => {
    if (v.kind === "project") {
      if (!projects.pj.projects.some((p) => p.id === v.id)) return false;
      projects.openProject(v.id, undefined, undefined, tab);
    } else if (v.kind === "app") {
      if (!apps.some((a) => a.id === v.id && a.enabled)) return false;
      frames.openApp(v.id);
    } else go(v);
    return true;
  }, phone);
  const app = view.kind === "app" ? apps.find((a) => a.id === view.id) : undefined;
  const last = projectBefore(view.kind === "project" ? view.id : "", (id) =>
    projects.pj.projects.some((p) => p.id === id),
  );
  useCommands(null, {
    "window.reload": () => location.reload(),
    "window.inspect": ownWindow ? () => askWindow("inspect") : undefined,
    "code.back": goBack,
    "code.forward": goForward,
    "project.last": last ? () => projects.openProject(last) : undefined,
    "view.sidebar": toggleNarrow,
    "view.leftBar": toggleNarrow,
    "view.terminal": toggleTerm,
    "chat.new": ai ? () => go({ kind: "chat", id: null }) : undefined,
    "games.toggle": () => {
      void api<{ on: boolean }>("/api/games")
        .then((g) => post("/api/games/now", { on: !g.on }))
        .catch(() => {});
    },
    "app.reload": app && (() => frames.reload(app.id)),
    "app.restart": app?.restart && app.running ? () => void frames.restartApp(app) : undefined,
    "settings.open": () => openSettings(),
    "settings.theme": () => openSettings({ place: "theme" }),
    "settings.usage": ai ? () => openSettings({ place: "usage" }) : undefined,
    "settings.keys": () => openSettings({ place: "keys" }),
    "settings.lsp": ai ? () => openSettings({ place: "lsp" }) : undefined,
    "settings.editor": ai ? () => openSettings({ place: "editor" }) : undefined,
  });
}
