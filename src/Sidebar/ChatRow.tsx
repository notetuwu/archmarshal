// One chat in the left bar, as a line: what it's doing, its name, when it was last used, and its actions under the
// pointer (rename, delete, and what the caller adds). Double-click or F2 renames it in place.
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { FolderKanban, MessageSquare, Pencil, Trash2 } from "lucide-react";
import type { ChatRun } from "../../shared/projects";
import { askConfirm } from "../Ask";
import { openMenu } from "../ContextMenu";
import { RunMark, shortAgo } from "../projects/parts";

interface Props {
  c: { id: string; title: string; updatedAt: number };
  o: { on: boolean; open: () => void; more?: ReactNode; inset?: boolean; acts?: ReactNode; toProject?: () => void };
  run?: ChatRun;
  unread: boolean;
  naming: string;
  setNaming: (id: string) => void;
  onRenameChat: (id: string, title: string) => void;
  onDeleteChat: (id: string) => void;
}

/** One chat, as a line. */
export function ChatRow({ c, o, run, unread, naming, setNaming, onRenameChat, onDeleteChat }: Props) {
  const { t } = useTranslation("common");
  const rename = () => setNaming(c.id);
  const remove = async () => {
    const ask = t("sidebar.deleteChatConfirm", { title: c.title });
    if (await askConfirm({ ask, ok: t("actions.delete"), danger: true })) onDeleteChat(c.id);
  };
  return naming === c.id ? (
    <input
      className="rename"
      autoFocus
      defaultValue={c.title}
      maxLength={80}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={(e) => {
        const now = e.currentTarget.value.trim();
        setNaming("");
        if (now && now !== c.title) onRenameChat(c.id, now);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") setNaming("");
      }}
    />
  ) : (
    <div
      role="button"
      tabIndex={0}
      className={`nav row${o.on ? " on" : ""}${o.inset ? " inset" : ""}`}
      title={`${c.title || t("sidebar.newChat")}${run?.doing && run.state !== "idle" ? `\n${run.doing}` : ""}`}
      onClick={o.open}
      onDoubleClick={rename}
      onContextMenu={(e) =>
        openMenu(e, [
          { icon: MessageSquare, label: t("contextMenu.open"), hint: "Enter", run: o.open },
          { icon: Pencil, label: t("actions.rename"), hint: "F2", run: rename },
          o.toProject && { icon: FolderKanban, label: t("contextMenu.makeProject"), run: o.toProject },
          "-",
          { icon: Trash2, label: t("actions.delete"), run: () => void remove() },
        ])
      }
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter") o.open();
        if (e.key === "F2") setNaming(c.id);
      }}
    >
      <RunMark run={run} unread={unread} />
      <span className="grow">{c.title || t("sidebar.newChat")}</span>
      {o.more}
      <span className="row-time">{shortAgo(c.updatedAt)}</span>
      <span className="row-acts">
        {o.acts}
        <button
          className="icon-btn"
          title={t("actions.rename")}
          onClick={(e) => {
            e.stopPropagation();
            setNaming(c.id);
          }}
        >
          <Pencil />
        </button>
        <button
          className="icon-btn"
          title={t("sidebar.deleteChatTip")}
          onClick={(e) => {
            e.stopPropagation();
            void remove();
          }}
        >
          <Trash2 />
        </button>
      </span>
    </div>
  );
}
