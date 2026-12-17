// Archmarshal on a phone (a window narrower than PHONE_PX): a page of its own in the manner of the Claude app, in
// Archmarshal's theme. A bar at the top (the drawer's button, where you are, a new chat and the chat's menu), the
// chat or the projects below, and a drawer from the left with the recent chats and the projects, search and
// settings. The chat is the same ChatView as on the computer. By touch (gestures.ts): the drawer follows a swipe,
// the top bar steps aside while scrolling down.
import { askConfirm, askText } from "../Ask";
import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  ChevronLeft,
  Ellipsis,
  FolderKanban,
  Mail,
  Menu,
  Pencil,
  Search,
  Settings,
  SquarePen,
  Trash2,
} from "lucide-react";
import type { ChatSummary, ModelInfo } from "../../shared/types";
import { MeterButton, MeterSheet, useMeter, type Ring } from "./Meter";
import { useBarHides, useDrawerSwipe, useShortScreen } from "./gestures";
import { Mark } from "../Mark";
import { Projects } from "../projects/runs";
import { RunMark, shortAgo } from "../projects/parts";

/** Below this width the phone's page is shown; on a touch screen this low too (a phone turned sideways). */
export const PHONE_PX = 700;
const query = `(max-width: ${PHONE_PX}px), (pointer: coarse) and (max-height: 500px)`;
export function usePhone(): boolean {
  const [phone, setPhone] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query),
      on = () => setPhone(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return phone;
}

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
  const { projects, runs } = useContext(Projects);
  const meter = useMeter(model, ring),
    [sheet, setSheet] = useState(false);
  const [drawer, setDrawer] = useState(false),
    [find, setFind] = useState(""),
    [menu, setMenu] = useState(false);
  const title = chatId
    ? chats.find((c) => c.id === chatId)?.title ||
      projects.flatMap((p) => p.chats).find((c) => c.id === chatId)?.title ||
      ""
    : "";
  // (Every chat, a project's too, newest first: on a phone they're one list.)
  const all = useMemo(
    () =>
      [
        ...chats.map((c) => ({ id: c.id, title: c.title, at: c.updatedAt, project: "" })),
        ...projects.flatMap((p) =>
          p.chats
            .filter((c) => !c.startedBy)
            .map((c) => ({ id: c.id, title: c.title, at: c.updatedAt, project: p.name })),
        ),
      ]
        .filter((c, i, l) => l.findIndex((x) => x.id === c.id) === i)
        .sort((a, b) => b.at - a.at),
    [chats, projects],
  );
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = all.filter((c) => words.every((w) => `${c.title} ${c.project}`.toLowerCase().includes(w)));
  const root = useRef<HTMLDivElement>(null),
    main = useRef<HTMLDivElement>(null);
  useDrawerSwipe(root, drawer, setDrawer);
  useShortScreen();
  const barHidden = useBarHides(main, `${chatId}:${tab}`);
  const open = (id: string | null) => {
    onChat(id);
    onTab("chat");
    setDrawer(false);
    setFind("");
  };
  useEffect(() => {
    if (!drawer) setFind("");
  }, [drawer]);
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
      <nav className="ph-drawer" aria-label={brand} aria-hidden={!drawer}>
        <div className="ph-brand">
          <Mark />
          <span>{brand}</span>
        </div>
        <button type="button" className="ph-row strong" onClick={() => open(null)}>
          <SquarePen /> {t("sidebar.newChat")}
        </button>
        <button
          type="button"
          className={`ph-row${tab === "projects" ? " on" : ""}`}
          onClick={() => {
            onTab("projects");
            setDrawer(false);
            window.dispatchEvent(new CustomEvent("phone:project", { detail: "" }));
          }}
        >
          <FolderKanban /> <span>{t("sidebar.projects")}</span>
        </button>
        {hasMail && (
          <button
            type="button"
            className={`ph-row${tab === "mail" ? " on" : ""}`}
            onClick={() => {
              onTab("mail");
              setDrawer(false);
            }}
          >
            <Mail /> <span>{t("phone.mail")}</span>
            {!!mailUnread && <b className="ph-count">{mailUnread}</b>}
          </button>
        )}
        <div className="ph-list">
          {tab === "mail" && <div id="ph-drawer-mail" className="ph-mail-places" />}
          <div className="ph-head">{words.length ? t("sidebar.search") : t("phone.recents")}</div>
          {shown.map((c) => (
            <button
              type="button"
              key={c.id}
              className={`ph-row${c.id === chatId && tab === "chat" ? " on" : ""}`}
              onClick={() => open(c.id)}
            >
              {runs[c.id] && runs[c.id].state !== "idle" ? <RunMark run={runs[c.id]} /> : null}
              <span>{c.title || t("phone.untitled")}</span>
              {c.project && <small>{c.project}</small>}
            </button>
          ))}
          {!shown.length && (
            <span className="ph-none">{words.length ? t("phone.nothingFound") : t("sidebar.noChats")}</span>
          )}
        </div>
        <div className="ph-drawer-foot">
          <button
            type="button"
            className="ph-round"
            title={t("sidebar.settings")}
            aria-label={t("sidebar.settings")}
            onClick={() => {
              setDrawer(false);
              onSettings();
            }}
          >
            <Settings />
          </button>
          <label className="ph-find">
            <Search />
            <input
              value={find}
              onChange={(e) => setFind(e.target.value)}
              placeholder={t("sidebar.search")}
              aria-label={t("sidebar.search")}
            />
          </label>
        </div>
      </nav>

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
                <div className="menu down ph-menu" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    className="menu-item"
                    onClick={async () => {
                      setMenu(false);
                      const next = await askText({
                        title: t("phone.renameTitle", { title }),
                        label: t("phone.renamePrompt"),
                        value: title,
                        ok: t("actions.rename"),
                      });
                      if (next && next.trim()) onRename(chatId, next.trim());
                    }}
                  >
                    <Pencil /> <span className="grow">{t("phone.rename")}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="menu-item"
                    onClick={async () => {
                      setMenu(false);
                      if (
                        await askConfirm({
                          ask: t("sidebar.deleteChatConfirm", { title }),
                          ok: t("actions.delete"),
                          danger: true,
                        })
                      ) {
                        onDelete(chatId);
                        onChat(null);
                      }
                    }}
                  >
                    <Trash2 /> <span className="grow">{t("sidebar.deleteChatTip")}</span>
                  </button>
                </div>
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

/** The projects, and one project's chats. */
function ProjectsPage({ onChat }: { onChat: (id: string) => void }) {
  const { t } = useTranslation("common");
  const { projects, runs } = useContext(Projects);
  const [at, setAt] = useState("");
  useEffect(() => {
    const go = (e: Event) => setAt(String((e as CustomEvent).detail || ""));
    window.addEventListener("phone:project", go);
    return () => window.removeEventListener("phone:project", go);
  }, []);
  const p = projects.find((x) => x.id === at);
  if (p)
    return (
      <div className="ph-page">
        <button type="button" className="ph-back" onClick={() => setAt("")}>
          <ChevronLeft /> {t("sidebar.projects")}
        </button>
        <h1>{p.name}</h1>
        <small className="ph-sub">{p.folder}</small>
        <div className="ph-head">{t("sidebar.chats")}</div>
        {p.chats
          .filter((c) => !c.startedBy)
          .sort((a, b) => b.updatedAt - a.updatedAt)
          .map((c) => (
            <button type="button" key={c.id} className="ph-item" onClick={() => onChat(c.id)}>
              <span className="ph-item-main">
                <b>
                  {runs[c.id] && runs[c.id].state !== "idle" && <RunMark run={runs[c.id]} />}
                  {c.title}
                </b>
                {c.last?.text && <small>{c.last.text}</small>}
              </span>
              <small className="ph-when">{shortAgo(c.updatedAt)}</small>
            </button>
          ))}
        {!p.chats.length && <span className="ph-none">{t("sidebar.noChats")}</span>}
      </div>
    );
  return (
    <div className="ph-page">
      <h1>{t("sidebar.projects")}</h1>
      {[...projects]
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((x) => (
          <button type="button" key={x.id} className="ph-item" onClick={() => setAt(x.id)}>
            <FolderKanban className="ph-item-icon" />
            <span className="ph-item-main">
              <b>{x.name}</b>
              <small>{t("sidebar.chatCount", { count: x.chats.length })}</small>
            </span>
            <small className="ph-when">{shortAgo(x.updatedAt)}</small>
          </button>
        ))}
      {!projects.length && <span className="ph-none">{t("phone.noProjects")}</span>}
    </div>
  );
}
