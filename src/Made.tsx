// What Archmarshal's own tools show in an answer (server/own/tools.ts): the OK one of them waits for in a plain chat
// (code mode's asking card, Approval.tsx, as it asks there), and what one made, as a card that opens it (the way an
// artifact's card opens its code). Nothing goes there by itself: the person may be in the middle of something.
import { useContext } from "react";
import { FolderKanban, MessageSquare } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Made, Part } from "../shared/types";
import { Approval } from "./code/Approval";
import { StepsHost } from "./code/StepsHost";
import { Projects } from "./projects/runs";

/** A tool's part of a plain chat that waits for the person's OK: Deny or Allow, once. */
export function OwnAsk({ part, chatId }: { part: Extract<Part, { type: "tool" }>; chatId: string | null }) {
  return (
    <StepsHost.Provider value={{ chatId }}>
      <Approval
        step={{
          type: "code",
          id: part.id,
          tool: "Archmarshal",
          kind: "other",
          label: part.label,
          status: "asking",
          once: true,
          ask: part.ask || part.label,
        }}
      />
    </StepsHost.Provider>
  );
}

/** A project a chat made (or found already there), or a chat it started: a click opens it. */
export function MadeCard({ made }: { made: Made }) {
  const { t } = useTranslation("chat");
  const pj = useContext(Projects);
  if (made.kind === "chat") return <ChatCard made={made} />;
  const now = pj.projects.find((p) => p.id === made.id);
  const gone = pj.projects.length > 0 && !now;
  return (
    <button
      type="button"
      className="art-card"
      disabled={gone}
      onClick={() => pj.openProject(made.id)}
      title={gone ? t("made.projectGoneTip") : t("made.openTip", { name: now?.name || made.name })}
    >
      <FolderKanban />
      <b>{now?.name || made.name}</b>
      <small>{gone ? t("made.projectGone") : t("made.project", { folder: now?.folder || made.folder })}</small>
    </button>
  );
}

/** A chat another one started (server/own/chats.ts, chat_start): a click opens it, in its project when it's in one. */
function ChatCard({ made }: { made: Extract<Made, { kind: "chat" }> }) {
  const { t } = useTranslation("chat");
  const pj = useContext(Projects),
    project = made.project ? pj.projects.find((p) => p.id === made.project) : undefined;
  const title = pj.byChat.get(made.id)?.title || made.name;
  return (
    <button
      type="button"
      className="art-card"
      onClick={() => pj.openChat(made.id)}
      title={t("made.openTip", { name: title })}
    >
      <MessageSquare />
      <b>{title}</b>
      <small>{project ? t("made.chatIn", { project: project.name }) : t("made.chat")}</small>
    </button>
  );
}
