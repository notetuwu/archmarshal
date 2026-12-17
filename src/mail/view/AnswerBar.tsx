// Under the email being read: Reply, Reply all (when it went to several), Forward, or Continue a draft; and which
// email of the conversation it is.
import { Forward, PenLine, Reply, ReplyAll } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatNumber } from "../../i18n/format";
import type { Full, Msg } from "../types";
import type { MailActions } from "./useMailActions";

interface Props {
  thread: Full;
  current: Msg;
  several: boolean;
  actions: MailActions;
}

export function AnswerBar({ thread, current, several, actions }: Props) {
  const { t } = useTranslation("mail");
  const { answer, continueDraft } = actions;
  return (
    <div className="mail-answer">
      {current.draft ? (
        <button className="btn primary" onClick={() => continueDraft(current)}>
          <PenLine /> {t("read.continueDraft")}
        </button>
      ) : (
        <>
          <button className="btn" onClick={() => answer(current, "reply")}>
            <Reply /> {t("read.reply")}
          </button>
          {several && (
            <button className="btn" onClick={() => answer(current, "all")}>
              <ReplyAll /> {t("read.replyAll")}
            </button>
          )}
          <button className="btn" onClick={() => answer(current, "forward")}>
            <Forward /> {t("read.forward")}
          </button>
        </>
      )}
      {thread.messages.length > 1 && (
        <span className="muted">
          {t("read.position", {
            n: formatNumber(thread.messages.findIndex((m) => m.id === current.id) + 1),
            total: formatNumber(thread.messages.length),
          })}
        </span>
      )}
    </div>
  );
}
