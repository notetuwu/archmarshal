// The top of the reading view: back, the subject, and the tools: archive, bin, unread, star, labels (for an account
// that may change things), pictures, dark colours, Gmail, and the model's Summarize, Translate and Ask.
import {
  Archive,
  ArrowLeft,
  ExternalLink,
  ImageOff,
  Inbox,
  MailOpen,
  MessageCircleQuestion,
  Moon,
  Sparkles,
  Star,
  Sun,
  Tag,
  Trash2,
  Undo2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { aiOn } from "../../side";
import { DARK } from "../places";
import type { Full, Label, Msg } from "../types";
import { LangMenu } from "./LangMenu";
import { Tool } from "./Tool";
import type { MailActions } from "./useMailActions";
import type { Reader } from "./useReader";
import type { Translator } from "./useTranslate";

interface Props {
  thread: Full;
  current: Msg;
  reader: Reader;
  tx: Translator;
  move: MailActions["move"];
  writable: boolean;
  own: Label[];
  remote: boolean;
  told: boolean;
  scheme: "light" | "dark";
  model: string;
  chatting: boolean;
  askChat: (text?: string) => void;
  closeSide: () => void;
}

export function ReadHead(props: Props) {
  const { thread, current, reader, tx, move, writable, own, remote, told, scheme, model, chatting } = props;
  const { askChat, closeSide } = props;
  const { setOpen, labelling, setLabelling, pictures, setPictures, dark, setDark } = reader;
  const { t } = useTranslation("mail");
  return (
    <div className="mail-head">
      <button className="icon-btn mail-back" title={t("read.back")} onClick={() => setOpen(null)}>
        <ArrowLeft />
      </button>
      <h1 title={thread.subject}>{thread.subject}</h1>
      <div className="mail-tools">
        {writable && (
          <>
            {thread.trash ? (
              <Tool title={t("read.restoreTip")} icon={Undo2} onUse={() => move(thread, "untrash")} />
            ) : thread.spam ? (
              <Tool title={t("read.notSpamTip")} icon={Inbox} onUse={() => move(thread, "notspam")} />
            ) : (
              <>
                {thread.inbox ? (
                  <Tool title={t("read.archiveTip")} icon={Archive} onUse={() => move(thread, "archive")} />
                ) : (
                  <Tool title={t("read.toInboxTip")} icon={Inbox} onUse={() => move(thread, "inbox")} />
                )}
                <Tool title={t("read.binTip")} icon={Trash2} onUse={() => move(thread, "trash")} />
              </>
            )}
            <Tool title={t("read.markUnreadTip")} icon={MailOpen} onUse={() => move(thread, "unread")} />
            <button
              className={`icon-btn${thread.starred ? " on" : ""}`}
              title={thread.starred ? t("read.unstarTip") : t("read.starTip")}
              onClick={() => move(thread, thread.starred ? "unstar" : "star")}
            >
              <Star className={thread.starred ? "starred" : ""} />
            </button>
            {own.length > 0 && (
              <span className="mail-pop">
                <Tool
                  title={t("read.labelsTip")}
                  icon={Tag}
                  on={labelling || thread.labels.length > 0}
                  onUse={() => setLabelling((l) => !l)}
                />
                {labelling && (
                  <span className="mail-menu">
                    {own.map((l) => (
                      <label key={l.id} className="check">
                        <input
                          type="checkbox"
                          checked={thread.labels.includes(l.id)}
                          onChange={(e) => move(thread, `${e.target.checked ? "label" : "unlabel"}:${l.id}`)}
                        />{" "}
                        {l.name}
                      </label>
                    ))}
                  </span>
                )}
              </span>
            )}
            <i />
          </>
        )}
        {remote && !pictures && <Tool title={t("read.picturesTip")} icon={ImageOff} onUse={() => setPictures(true)} />}
        {scheme === "dark" && !!current.html && (
          <Tool
            title={dark ? t("read.originalColoursTip") : t("read.darkTip")}
            icon={dark ? Sun : Moon}
            onUse={() =>
              setDark((d) => {
                localStorage.setItem(DARK, d ? "off" : "on");
                return !d;
              })
            }
          />
        )}
        <a
          className="icon-btn"
          href={`https://mail.google.com/mail/?authuser=${encodeURIComponent(thread.account)}#all/${thread.id}`}
          target="_blank"
          rel="noreferrer"
          title={t("read.gmailTip")}
        >
          <ExternalLink />
        </a>
        {aiOn() && (
          <>
            <i />
            <button
              className="mail-ai"
              disabled={!model}
              title={t("read.summarizeTip")}
              onClick={() => askChat(t("side.hintSummary"))}
            >
              <Sparkles /> {t("read.summarize")}
            </button>
            <LangMenu tx={tx} current={current} model={model} told={told} />
            <button
              className={`mail-ai${chatting ? " on" : ""}`}
              title={t("read.askTip")}
              onClick={() => (chatting ? closeSide() : askChat())}
            >
              <MessageCircleQuestion /> {t("read.ask")}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
