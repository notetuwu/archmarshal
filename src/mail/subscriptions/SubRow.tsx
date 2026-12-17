// One sender in Mail → Subscriptions: picked or not, who it is, its latest subject, how much it sends, and how it's
// left (or how leaving it went), with its web page and its emails a click away.
import { CheckCircle2, ExternalLink, MailX, Search, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Avatar } from "../../Avatar";
import { formatNumber } from "../../i18n/format";
import { HOW, when, type Outcome, type Sub } from "./subs";

interface Props {
  s: Sub;
  r?: Outcome;
  can: boolean;
  picked: boolean;
  busy: boolean;
  several: boolean;
  canWrite: (email: string) => boolean;
  toggle: (s: Sub) => void;
  openPage: (s: Sub, link: string) => void;
  onSearch: (q: string, account: string) => void;
}

export function SubRow({ s, r, can, picked, busy, several, canWrite, toggle, openPage, onSearch }: Props) {
  const { t } = useTranslation("mail");
  const link = r?.web || s.web;
  return (
    <div
      className={`subs-row${picked && can ? " on" : ""}${(s.done && !s.done.since) || r?.ok ? " left" : ""}`}
      onClick={() => can && !busy && toggle(s)}
    >
      <input
        type="checkbox"
        checked={picked && can}
        disabled={!can || busy}
        onChange={() => toggle(s)}
        onClick={(e) => e.stopPropagation()}
        aria-label={t("subs.selectAria", { name: s.name })}
      />
      <Avatar name={s.name} />
      <span className="who">
        <b>{s.name}</b>
        <span className="muted">{s.address}</span>
        {several && <small className="muted">{s.account}</small>}
      </span>
      <span className="subj">{s.subject}</span>
      <span
        className="n"
        title={
          s.unread
            ? t("subs.countTipUnread", { count: s.count, unread: formatNumber(s.unread), date: when(s.date) })
            : t("subs.countTip", { count: s.count, date: when(s.date) })
        }
      >
        <b>{formatNumber(s.count)}</b> · {when(s.date)}
        {s.unread ? <i> · {t("subs.unread", { count: s.unread })}</i> : null}
      </span>
      <span className="state" onClick={(e) => e.stopPropagation()}>
        {r ? (
          <span className={r.ok ? "ok" : "warn"} title={r.text}>
            {r.ok ? <CheckCircle2 /> : <TriangleAlert />} {r.text}
          </span>
        ) : s.done ? (
          s.done.since ? (
            <span className="warn" title={t("subs.stillSendingTip", { date: when(s.done.at) })}>
              <MailX /> {t("subs.stillSending")}
            </span>
          ) : (
            <span className="ok">
              <CheckCircle2 /> {t("subs.left", { date: when(s.done.at) })}
            </span>
          )
        ) : (
          <span className="chip" title={t(HOW[s.how][1])}>
            {t(HOW[s.how][0])}
          </span>
        )}
        {link && (s.how === "web" || (r && !r.ok)) && (
          <button className="btn small" onClick={() => openPage(s, link)}>
            <ExternalLink /> {t("subs.openPage")}
          </button>
        )}
        {s.how === "mailto" && !canWrite(s.account) && !r && (
          <span className="muted" title={t("subs.readOnlyTip")}>
            {t("subs.readOnly")}
          </span>
        )}
        <button
          className="icon-btn"
          title={t("subs.showEmailsTip")}
          onClick={() => onSearch(`from:${s.address}`, s.account)}
        >
          <Search />
        </button>
      </span>
    </div>
  );
}
