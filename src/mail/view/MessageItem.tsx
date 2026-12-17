// One email of the conversation being read: closed, a line (who, the start of its text, when); open, who it's to, its
// files, its translation, and its body. A long conversation's folded middle opens from above it.
import { ChevronDown, Paperclip } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Avatar } from "../../Avatar";
import { formatDateTime } from "../../i18n/format";
import { size, when } from "../format";
import type { Full, Msg } from "../types";
import { Body } from "./MailBody";
import { TranslatedBar } from "./TranslatedBar";
import type { Reader } from "./useReader";
import type { Translator } from "./useTranslate";

interface Props {
  m: Msg;
  /** How many emails are folded away above it. */
  gap: number;
  thread: Full;
  current: Msg;
  reader: Reader;
  tx: Translator;
  told: Translator["tr"];
  scheme: "light" | "dark";
}

export function MessageItem({ m, gap, thread, current, reader, tx, told, scheme }: Props) {
  const { t } = useTranslation("mail");
  const { closed, setClosed, setShown, setFolded, pictures, dark } = reader;
  const on = m.id === current.id && !closed;
  const pick = () => {
    if (m.id === current.id && !closed && thread.messages.length > 1) setClosed(true);
    else {
      setShown(m.id);
      setClosed(false);
    }
  };
  return (
    <div className={`mail-msg${on ? " on" : ""}`}>
      {gap > 0 && (
        <button className="mail-gap" onClick={() => setFolded(false)}>
          {t("read.moreEmails", { count: gap })}
        </button>
      )}
      <div
        className="mail-from"
        role="button"
        tabIndex={0}
        title={on && thread.messages.length > 1 ? t("read.collapseTip") : undefined}
        onClick={pick}
        onKeyDown={(e) => {
          if (e.key === "Enter") pick();
        }}
      >
        <Avatar name={m.mine || m.draft ? t("me") : m.name} big={on} />
        <div className="fill">
          <b>{m.mine || m.draft ? t("me") : m.name}</b>
          {m.draft && <em>{t("list.draft")}</em>}
          {on && !m.mine && m.address && m.address !== m.name && <span className="muted"> {m.address}</span>}
          <small>
            {on
              ? !m.to && m.draft
                ? t("read.noRecipients")
                : m.cc
                  ? t("read.toCc", { to: m.to || m.account, cc: m.cc })
                  : t("read.to", { to: m.to || m.account })
              : m.text.replace(/\s+/g, " ").slice(0, 160)}
          </small>
        </div>
        {!on && m.files.length > 0 && <Paperclip />}
        <time title={formatDateTime(new Date(m.date), { dateStyle: "full", timeStyle: "short" })}>
          {on ? formatDateTime(new Date(m.date)) : when(m.date)}
        </time>
        {!on && thread.messages.length > 1 && <ChevronDown className="chev" />}
      </div>
      {on && m.files.length > 0 && (
        <div className="mail-files">
          {m.files.map((f) => (
            <a
              key={f.n}
              className="chip"
              href={`/api/mail/attachment?${new URLSearchParams({ account: m.account, id: m.id, n: String(f.n) })}`}
              download={f.name}
              title={t("read.downloadTip", { name: f.name })}
            >
              <Paperclip /> {f.name}
              {f.size ? <span className="muted"> {size(f.size)}</span> : null}
            </a>
          ))}
        </div>
      )}
      {on && told && <TranslatedBar told={told} tx={tx} />}
      {on &&
        (told?.show && told.text ? (
          <pre className="mail-plain">{told.text}</pre>
        ) : (
          <Body m={m} pictures={pictures} dark={dark && scheme === "dark"} />
        ))}
    </div>
  );
}
