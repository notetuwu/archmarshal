// Everything the frame holds, put together from its parts (the use*.ts files beside this one): the settings, the
// lists, the place shown, the chat and the projects kept loaded, the terminals, Mail and the apps' pages.
import { useRef, useState } from "react";
import { api, post } from "../api";
import { useCommands } from "../commands";
import { usePhone, type PhoneTab } from "../phone/Phone";
import type { Ring } from "../phone/Meter";
import type { View } from "./types";
import { useLists } from "./useLists";
import { useActiveModel, useSettings } from "./useSettings";
import { useLayout } from "./useLayout";
import { useChatSlot } from "./useChatSlot";
import { useProjectSlots } from "./useProjectSlots";
import { useTerminals } from "./useTerminals";
import { useMail } from "./useMail";
import { useAppFrames } from "./useAppFrames";
import { useStart } from "./useStart";
import { useGoTo } from "./useGoTo";
import { usePlace } from "./usePlace";

export function useFrame() {
  /** This page was opened from another device that isn't paired (server/remote/): it pairs first. */
  const [locked, setLocked] = useState(false);
  const phone = usePhone(),
    [phoneTab, setPhoneTab] = useState<PhoneTab>("chat");
  /** How full the main chat's context is: the phone shows it in its top bar. */
  const [ring, setRing] = useState<Ring | null>(null);
  const lists = useLists();
  const settings = useSettings(lists.refreshModels);
  const { openSettings } = settings;
  const [view, setView] = useState<View>({ kind: "chat", id: null });
  const layout = useLayout();
  const model = useActiveModel(lists.models, settings.settings);
  const [games, setGames] = useState(false);
  const chat = useChatSlot();
  const goRef = useRef<(v: View) => void>(() => {});
  const openAppRef = useRef<(id: string, target?: unknown) => void>(() => {});
  const projects = useProjectSlots({
    talking: chat.talking,
    chats: lists.chats,
    refreshChats: lists.refreshChats,
    view,
    setView,
    goRef,
    freshChat: chat.freshChat,
  });
  const { pj, openProject } = projects;
  const go = (v: View) => {
    // (A chat that belongs to a project is shown there, with the project's other chats.)
    const of = v.kind === "chat" && v.id ? pj.byChat.get(v.id) : undefined;
    if (of) return openProject(of.project, of.id);
    if (v.kind === "project") return openProject(v.id);
    if (v.kind === "chat" && (v.id !== chat.chatId || v.id === null)) chat.showChat(v.id);
    setView(v);
  };
  goRef.current = go;
  const terms = useTerminals(view, chat.chatId, projects.shownProject?.folder || "");
  const mail = useMail(lists.apps, setView, openAppRef);
  const frames = useAppFrames({
    settings: settings.settings,
    apps: lists.apps,
    setView,
    openSettings,
    refreshApps: lists.refreshApps,
    waitingForApps: lists.waitingForApps,
    setMailTarget: mail.setMailTarget,
    setMailOpened: mail.setMailOpened,
    openAppRef,
  });
  const start = useStart({
    apps: lists.apps,
    appsIn: lists.appsIn,
    openProject,
    goRef,
    setView,
    openAppRef,
    setSettings: settings.setSettings,
    setLocked,
  });
  const searchQuery = useGoTo({ openProject, openSettings, goRef, openAppRef, showTerm: terms.showTerm });
  usePlace({
    view,
    waiting: start.waiting,
    chats: lists.chats,
    projects: pj.projects,
    apps: lists.apps,
    termOpen: terms.termOpen,
    begun: start.begun,
  });
  // The frame's commands (commands/; Ctrl+Shift+P lists them). A code view's own come first where it's shown: Ctrl+B
  // there folds its files, and elsewhere the left bar.
  useCommands(null, {
    "window.reload": () => location.reload(),
    "view.sidebar": layout.toggleNarrow,
    "view.leftBar": layout.toggleNarrow,
    "view.terminal": terms.toggleTerm,
    "chat.new": () => go({ kind: "chat", id: null }),
    "games.toggle": () => {
      void api<{ on: boolean }>("/api/games")
        .then((g) => post("/api/games/now", { on: !g.on }))
        .catch(() => {});
    },
    "settings.open": () => openSettings(),
    "settings.usage": () => openSettings({ place: "usage" }),
    "settings.keys": () => openSettings({ place: "keys" }),
    "settings.lsp": () => openSettings({ place: "lsp" }),
    "settings.editor": () => openSettings({ place: "editor" }),
  });
  const renameChat = async (id: string, title: string) => {
    await api(`/api/chats/${id}`, { method: "PATCH", body: JSON.stringify({ title }) }).catch(() => {});
    lists.refreshChats();
    pj.refresh();
  };
  return {
    locked,
    phone,
    phoneTab,
    setPhoneTab,
    ring,
    setRing,
    ...lists,
    ...settings,
    ...model,
    view,
    setView,
    go,
    layout,
    games,
    setGames,
    chat,
    projects,
    terms,
    mail,
    frames,
    start,
    searchQuery,
    renameChat,
  };
}

/** What the frame's parts (FramePage, FrameSidebar, PhoneFrame…) are given. */
export type Frame = ReturnType<typeof useFrame>;
