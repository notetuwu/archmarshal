// The project's chats as a list in its own side bar: a new chat, the Overview, the chats the person started, the last
// active first, and folded under them the ones those chats started. A row is the left bar's (../../Sidebar/ChatRow).
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, ChevronRight, House, Plus } from "lucide-react";
import type { ChatRun } from "../../../shared/projects";
import { ChatRow } from "../../Sidebar/ChatRow";
import type { PChat } from "./types";

/** How many are listed before "Show all". */
const FIRST = 40;

export function ChatsPane({
  own,
  started,
  front,
  runs,
  unread,
  atHome,
  onHome,
  onNew,
  onOpen,
  onRename,
  onDelete,
}: {
  own: PChat[];
  started: PChat[];
  /** The chat in front. */
  front: string;
  runs: Record<string, ChatRun>;
  unread: (c: PChat) => boolean;
  atHome: boolean;
  onHome: () => void;
  onNew: () => void;
  onOpen: (chat: string) => void;
  onRename: (chat: string, title: string) => void;
  onDelete: (chat: string) => void;
}) {
  const { t } = useTranslation("projects");
  const [naming, setNaming] = useState(""),
    [all, setAll] = useState(false),
    [more, setMore] = useState(false);
  const row = (c: PChat) => (
    <ChatRow
      key={c.id}
      c={c}
      run={runs[c.id]}
      unread={unread(c)}
      naming={naming}
      setNaming={setNaming}
      onRenameChat={onRename}
      onDeleteChat={onDelete}
      o={{ on: front === c.id, open: () => onOpen(c.id) }}
    />
  );
  return (
    <div className="ins-chats">
      <button type="button" className="nav" onClick={onNew}>
        <Plus />
        <span className="grow">{t("page.newChat")}</span>
      </button>
      <button type="button" className={`nav${atHome ? " on" : ""}`} onClick={onHome}>
        <House />
        <span className="grow">{t("page.overview")}</span>
      </button>
      <div className="side-list chats">
        {(all ? own : own.slice(0, FIRST)).map(row)}
        {!all && own.length > FIRST && (
          <button type="button" className="nav row quiet" onClick={() => setAll(true)}>
            <span className="grow">{t("inside.showAll", { count: own.length })}</span>
          </button>
        )}
      </div>
      {started.length > 0 && (
        <>
          <button type="button" className="ins-more" aria-expanded={more} onClick={() => setMore((m) => !m)}>
            {more ? <ChevronDown /> : <ChevronRight />}
            {t("inside.started", { count: started.length })}
          </button>
          {more && <div className="side-list chats">{started.map(row)}</div>}
        </>
      )}
    </div>
  );
}
