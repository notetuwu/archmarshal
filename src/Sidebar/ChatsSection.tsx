// The left bar's chats that belong to no project: their heading, and one line each (one that works in a folder can
// become a project from its line).
import { useContext, useState } from "react";
import { useTranslation } from "react-i18next";
import { FolderKanban, MessageSquare } from "lucide-react";
import type { ChatRun } from "../../shared/projects";
import type { ChatSummary } from "../../shared/types";
import type { View } from "../App";
import { Projects } from "../projects/runs";
import { ChatRow } from "./ChatRow";
import { Chev } from "./parts";

interface Props {
  chats: ChatSummary[];
  view: View;
  onView: (v: View) => void;
  unread: (id: string, run?: ChatRun) => boolean;
  naming: string;
  setNaming: (id: string) => void;
  onRenameChat: (id: string, title: string) => void;
  onDeleteChat: (id: string) => void;
  canBeProject?: string;
  onMakeProject?: (chatId: string) => void;
}

export function ChatsSection(props: Props) {
  const { chats, view, onView, unread, naming, setNaming, onRenameChat, onDeleteChat, canBeProject, onMakeProject } =
    props;
  const { t } = useTranslation("common");
  const { runs } = useContext(Projects);
  const [chatsOpen, setChatsOpen] = useState(true);
  return (
    <>
      <button className="nav group" onClick={() => setChatsOpen((o) => !o)}>
        <MessageSquare />
        <span className="grow">{t("sidebar.chats")}</span>
        <Chev open={chatsOpen} />
      </button>
      {chatsOpen && (
        <div className="side-list chats">
          {chats.length === 0 && (
            <span className="nav row quiet">
              <span className="row-mark" />
              <span className="grow">{t("sidebar.noChats")}</span>
            </span>
          )}
          {chats.map((c) => (
            <ChatRow
              key={c.id}
              c={c}
              run={runs[c.id]}
              unread={unread(c.id, runs[c.id])}
              naming={naming}
              setNaming={setNaming}
              onRenameChat={onRenameChat}
              onDeleteChat={onDeleteChat}
              o={{
                on: view.kind === "chat" && view.id === c.id,
                open: () => onView({ kind: "chat", id: c.id }),
                acts: canBeProject === c.id && onMakeProject && (
                  <button
                    className="icon-btn"
                    title={t("sidebar.makeProjectTip")}
                    onClick={(e) => {
                      e.stopPropagation();
                      onMakeProject(c.id);
                    }}
                  >
                    <FolderKanban />
                  </button>
                ),
              }}
            />
          ))}
        </div>
      )}
    </>
  );
}
