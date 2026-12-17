// Mail's reading view: the conversation open (or a placeholder while it opens, or why it couldn't), its top bar,
// its labels, its emails with the long middle folded, and the answers under the one being read.
import { useMemo } from "react";
import { ArrowLeft, Tag, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Label, Msg } from "../types";
import { AnswerBar } from "./AnswerBar";
import { MessageItem } from "./MessageItem";
import { ReadHead } from "./ReadHead";
import type { MailActions } from "./useMailActions";
import type { Reader } from "./useReader";
import type { Translator } from "./useTranslate";

interface Props {
  reader: Reader;
  tx: Translator;
  actions: MailActions;
  canWrite: (email: string) => boolean;
  labels: Record<string, Label[]>;
  scheme: "light" | "dark";
  model: string;
  chatting: boolean;
  askChat: (text?: string) => void;
  closeSide: () => void;
}

export function ReadPane(props: Props) {
  const { reader, tx, actions, canWrite, labels, scheme, model, chatting, askChat, closeSide } = props;
  const { open, setOpen, thread, threadError, shown, folded } = reader;
  const { t } = useTranslation("mail");
  const last = thread?.messages.at(-1),
    current = thread?.messages.find((m) => m.id === shown) || last;
  const remote = !!current && /<img\b[^>]*\bsrc\s*=\s*["']?https?:/i.test(current.html);
  const writable = thread ? canWrite(thread.account) : false;
  const several = !!current && (current.to.split(",").length > 1 || !!current.cc.trim());
  const own = thread ? labels[thread.account] || [] : [];
  // A long conversation folds its middle: the first email, the ones around the one being read, the last.
  const rows = useMemo(() => {
    const all = thread?.messages || [],
      at = all.findIndex((m) => m.id === current?.id);
    if (!folded || all.length <= 5) return all.map((m) => ({ m, gap: 0 }));
    const keep = new Set([0, at - 1, at, at + 1, all.length - 1].filter((i) => i >= 0 && i < all.length));
    const out: { m: Msg; gap: number }[] = [];
    let skipped = 0;
    all.forEach((m, i) => {
      if (keep.has(i)) {
        out.push({ m, gap: skipped });
        skipped = 0;
      } else skipped++;
    });
    return out;
  }, [thread, current, folded]);
  const told = tx.tr && current && tx.tr.id === current.id ? tx.tr : null;
  return (
    <div className="mail-read">
      {!open && <div className="empty">{t("read.empty")}</div>}
      {open && !thread && threadError && (
        <div className="empty">
          <span className="warn">
            <TriangleAlert style={{ verticalAlign: "-0.15em" }} /> {threadError}
          </span>
          <br />
          <button className="link-btn" onClick={() => setOpen(null)}>
            <ArrowLeft /> {t("read.back")}
          </button>
        </div>
      )}
      {open && !thread && !threadError && (
        <div className="mail-wait read" aria-busy="true" aria-label={t("read.opening")}>
          <i className="title" />
          <div className="mail-wait-row">
            <i className="av" />
            <span>
              <i />
              <i />
            </span>
          </div>
          <span className="body">
            <i />
            <i />
            <i />
            <i />
          </span>
        </div>
      )}
      {thread && last && current && (
        <>
          <ReadHead
            thread={thread}
            current={current}
            reader={reader}
            tx={tx}
            move={actions.move}
            writable={writable}
            own={own}
            remote={remote}
            told={!!told}
            scheme={scheme}
            model={model}
            chatting={chatting}
            askChat={askChat}
            closeSide={closeSide}
          />
          {thread.labels.length > 0 && (
            <div className="mail-labels">
              {thread.labels.map((id) => (
                <span key={id} className="chip">
                  <Tag /> {own.find((l) => l.id === id)?.name || t("read.label")}
                </span>
              ))}
            </div>
          )}
          <div className="mail-msgs">
            {rows.map(({ m, gap }) => (
              <MessageItem
                key={m.id}
                m={m}
                gap={gap}
                thread={thread}
                current={current}
                reader={reader}
                tx={tx}
                told={told}
                scheme={scheme}
              />
            ))}
          </div>
          {writable && <AnswerBar thread={thread} current={current} several={several} actions={actions} />}
        </>
      )}
    </div>
  );
}
