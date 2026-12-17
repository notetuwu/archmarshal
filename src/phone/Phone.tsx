// Archmarshal on a phone (a window narrower than PHONE_PX): a page of its own in the manner of the Claude app, in
// Archmarshal's theme. A bar at the top (the drawer's button, where you are, a new chat and the chat's menu), the
// chat or the projects below, and a drawer from the left with the recent chats and the projects, search and
// settings. The chat is the same ChatView as on the computer. By touch (gestures.ts): the drawer follows a swipe,
// the top bar steps aside while scrolling down.
import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Ellipsis, Menu, SquarePen } from "lucide-react";
import type { ChatSummary, ModelInfo } from "../../shared/types";
import { MeterButton, MeterSheet, useMeter, type Ring } from "./Meter";
import { useBarHides, useDrawerSwipe, useShortScreen } from "./gestures";
import { Projects } from "../projects/runs";
import { ChatMenu } from "./ChatMenu";
import { PhoneDrawer } from "./PhoneDrawer";
import { ProjectsPage } from "./ProjectsPage";

export { PHONE_PX, usePhone } from "./usePhone";

export type PhoneTab = "chat" | "projects" | "mail";
interface Props {
  brand: string;
  chats: ChatSummary[];
  chatId: string | null;
  tab: PhoneTab;
  onTab: (t: PhoneTab) => void;
  onChat: (id: string | null) => void;
  onSettings: () => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  /** The chat (kept, also while the projects show). */
  chat: ReactNode;
  overlay?: ReactNode;
  /** Mail, when an account is connected: a place of the drawer, kept once opened; and how many are unread. */
  mail?: ReactNode;
  hasMail?: boolean;
  mailUnread?: number;
  /** The chat's model, and how full its context is (the circle in the top bar). */
  model?: ModelInfo;
  ring: Ring | null;
}

export function PhoneShell({
  brand,
  chats,
  chatId,
  tab,
  onTab,
  onChat,
  onSettings,
  onRename,
  onDelete,
  chat,
  overlay,
  model,
  ring,
  mail,
  hasMail,
  mailUnread,
}: Props) {
  const { t } = useTranslation("common");
  const { projects } = useContext(Projects);
  const meter = useMeter(model, ring),
    [sheet, setSheet] = useState(false);
  const [drawer, setDrawer] = useState(false),
    [menu, setMenu] = useState(false);
  const title = chatId
    ? chats.find((c) => c.id === chatId)?.title ||
      projects.flatMap((p) => p.chats).find((c) => c.id === chatId)?.title ||
      ""
    : "";
  const root = useRef<HTMLDivElement>(null),
    main = useRef<HTMLDivElement>(null);
  useDrawerSwipe(root, drawer, setDrawer);
  useShortScreen();
  const barHidden = useBarHides(main, `${chatId}:${tab}`);
  const open = (id: string | null) => {
    onChat(id);
    onTab("chat");
    setDrawer(false);
  };
  // (Mail opens and closes the drawer from its own bar, and puts its places in it: phone:drawer, the slot below.)
  useEffect(() => {
    const on = (e: Event) => setDrawer(!!(e as CustomEvent).detail);
    window.addEventListener("phone:drawer", on);
    return () => window.removeEventListener("phone:drawer", on);
  }, []);
  useEffect(() => {
    window.dispatchEvent(new Event("phone:drawer-slot"));
  }, [tab]);
  useEffect(() => {
    setMenu(false);
  }, [chatId, tab]);
  // (No step in the browser's history for the drawer: going back from it went to the chat before, after a new chat
  // was picked in it. A swipe to the left closes it.)

  return (
    <div ref={root} className={`phone${drawer ? " drawer-open" : ""}`}>
      <PhoneDrawer
        brand={brand}
        chats={chats}
        chatId={chatId}
        tab={tab}
        drawer={drawer}
        setDrawer={setDrawer}
        onTab={onTab}
        open={open}
        onSettings={onSettings}
        hasMail={hasMail}
        mailUnread={mailUnread}
      />

      <div ref={main} className="ph-main" onClick={drawer ? () => setDrawer(false) : undefined}>
        <header className={`ph-top${(barHidden && !menu) || tab === "mail" ? " hide" : ""}`}>
          <button
            type="button"
            className="ph-round"
            aria-label={t("phone.menu")}
            onClick={(e) => {
              e.stopPropagation();
              setDrawer(true);
            }}
          >
            <Menu />
          </button>
          <b className="ph-title">{tab === "projects" ? "" : tab === "mail" ? t("phone.mail") : title}</b>
          {tab === "chat" && (
            <div className="ph-pill">
              <MeterButton percent={meter.percent} usage={meter.usage} onOpen={() => setSheet(true)} />
              <button
                type="button"
                aria-label={t("sidebar.newChat")}
                title={t("sidebar.newChat")}
                onClick={() => open(null)}
              >
                <SquarePen />
              </button>
              {chatId && (
                <button
                  type="button"
                  aria-label={t("phone.chatMenu")}
                  aria-expanded={menu}
                  onClick={() => setMenu((m) => !m)}
                >
                  <Ellipsis />
                </button>
              )}
              {menu && chatId && (
                <ChatMenu
                  chatId={chatId}
                  title={title}
                  setMenu={setMenu}
                  onRename={onRename}
                  onDelete={onDelete}
                  onChat={onChat}
                />
              )}
            </div>
          )}
        </header>
        <div className={`ph-body${tab === "chat" ? "" : " away"}`}>{chat}</div>
        {tab === "projects" && <ProjectsPage onChat={open} />}
        {mail && <div className={`ph-body ph-mail${tab === "mail" ? "" : " away"}`}>{mail}</div>}
      </div>
      {sheet && <MeterSheet m={meter} ring={ring} onClose={() => setSheet(false)} />}
      {overlay}
    </div>
  );
}
