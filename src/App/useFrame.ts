// Everything the frame holds, put together from its parts (the use*.ts files beside this one): the settings, the
// lists, the place shown, the chat and the projects kept loaded, the terminals, Mail and the apps' pages.
import { useRef, useState } from "react";
import { api } from "../api";
import { useFinder } from "../finder/useFinder";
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
import { useAppUpdate } from "./useAppUpdate";
import { useStart } from "./useStart";
import { useFrameCommands } from "./useFrameCommands";
import { useGoTo } from "./useGoTo";
import { usePlace } from "./usePlace";
import { homeApp, useHome } from "./useHome";
import { aiPlace, noteAi } from "../side";

export function useFrame() {
  /** This page was opened from another device that isn't paired (server/remote/): it pairs first. */
  const [locked, setLocked] = useState(false);
  const phone = usePhone(),
    [phoneTab, setPhoneTab] = useState<PhoneTab>("chat");
  /** How full the main chat's context is: the phone shows it in its top bar. */
  const [ring, setRing] = useState<Ring | null>(null);
  const lists = useLists();
  const settings = useSettings(lists.refreshModels, lists.refreshApps);
  const { openSettings } = settings;
  /** AI is used (Settings → Features): without it there are no chats, projects or models anywhere. */
  const ai = settings.settings?.side.ai !== false;
  noteAi(ai);
  const [view, setView] = useState<View>({ kind: "chat", id: null });
  const layout = useLayout();
  const [games, setGames] = useState(false);
  const chat = useChatSlot();
  const model = useActiveModel(lists.models, settings.settings, chat.chatKey, chat.chatId);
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
  const goHome = () => openAppRef.current(homeApp(settings.settings, lists.apps));
  const go = (v: View) => {
    // (Before the apps are listed it can't be told which: useHome goes there then.)
    if (!ai && aiPlace(v)) return lists.appsIn ? goHome() : setView(v);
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
  const updateApp = useAppUpdate(lists.refreshApps, frames.reload);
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
  useHome({ ai, view, waiting: !!start.waiting, appsIn: lists.appsIn, begun: start.begun, goHome });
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
  useFrameCommands({
    ...{ ai, view, go, frames, projects, phone, openSettings },
    apps: lists.apps,
    toggleNarrow: layout.toggleNarrow,
    toggleTerm: terms.toggleTerm,
  });
  useFinder({
    projects: ai ? pj.projects : [],
    chats: ai ? lists.chats : [],
    apps: lists.apps,
    openProject,
    openChat: (id) => go({ kind: "chat", id }),
    openApp: frames.openApp,
    openSettings,
  });
  const renameChat = async (id: string, title: string) => {
    await api(`/api/chats/${id}`, { method: "PATCH", body: JSON.stringify({ title }) }).catch(() => {});
    lists.refreshChats();
    pj.refresh();
  };
  return {
    ai,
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
    updateApp,
    start,
    searchQuery,
    renameChat,
  };
}

/** What the frame's parts (FramePage, FrameSidebar, PhoneFrame…) are given. */
export type Frame = ReturnType<typeof useFrame>;
