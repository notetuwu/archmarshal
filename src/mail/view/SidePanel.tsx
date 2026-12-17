// The chat beside Mail, as a panel on the right: about the conversation open (or Mail as a whole), with a new
// conversation and close at its top.
import type { Dispatch, ReactNode, SetStateAction } from "react";
import { MessageCircleQuestion, SquarePen, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Focus } from "../../../shared/types";
import { focusOf } from "../format";
import type { Full } from "../types";
import type { Side } from "./useSide";

interface Props {
  side: Side;
  setSide: Dispatch<SetStateAction<Side | null>>;
  thread: Full | null;
  hidden: boolean;
  chat: (
    side: { focus: Focus | null; hints: string[]; say?: { text: string; n: number } },
    key: number,
    hidden: boolean,
  ) => ReactNode;
}

export function SidePanel({ side, setSide, thread, hidden, chat }: Props) {
  const { t } = useTranslation("mail");
  return (
    <div className="chat-panel" hidden={!side.shown}>
      <div className="chat-panel-top">
        <b>
          <MessageCircleQuestion /> {side.focus ? t("side.title") : t("side.titleMail")}
        </b>
        <span className="fill" />
        <button
          className="icon-btn"
          title={t("side.newTip")}
          onClick={() => setSide((was) => was && { key: was.key + 1, focus: focusOf(thread), shown: true })}
        >
          <SquarePen />
        </button>
        <button
          className="icon-btn"
          title={t("side.closeTip")}
          onClick={() => setSide((was) => was && { ...was, shown: false })}
        >
          <X />
        </button>
      </div>
      {chat(
        {
          focus: side.focus,
          say: side.say,
          hints: side.focus
            ? [t("side.hintSummary"), t("side.hintTodo"), t("side.hintReply")]
            : [t("side.hintUnread"), t("side.hintWeek"), t("side.hintBills")],
        },
        side.key,
        hidden || !side.shown,
      )}
    </div>
  );
}
