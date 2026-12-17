// The phone's drawer from the left: a new chat, the projects, Mail, every chat newest first (found by typing), and
// Settings.
import { useContext, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { FolderKanban, Mail, Search, Settings, SquarePen } from "lucide-react";
import type { ChatSummary } from "../../shared/types";
import { Mark } from "../Mark";
import { Projects } from "../projects/runs";
import { RunMark } from "../projects/parts";
import type { PhoneTab } from "./Phone";

export function PhoneDrawer({
  brand,
  chats,
  chatId,
  tab,
  drawer,
  setDrawer,
  onTab,
  open,
  onSettings,
  hasMail,
  mailUnread,
}: {
  brand: string;
  chats: ChatSummary[];
  chatId: string | null;
  tab: PhoneTab;
  drawer: boolean;
  setDrawer: (on: boolean) => void;
  onTab: (t: PhoneTab) => void;
  /** Opens a chat (null: a new one). */
  open: (id: string | null) => void;
  onSettings: () => void;
  hasMail?: boolean;
  mailUnread?: number;
}) {
  const { t } = useTranslation("common");
  const { projects, runs } = useContext(Projects);
  const [find, setFind] = useState("");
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
  useEffect(() => {
    if (!drawer) setFind("");
  }, [drawer]);
  return (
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
  );
}
