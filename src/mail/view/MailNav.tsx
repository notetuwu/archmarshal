// Mail's bar on the left (on the phone: in the phone's drawer): Write, the accounts with their unread, the places,
// Subscriptions, the labels, and at the bottom a read-only account's warning and the desktop alerts.
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Bell, BellOff, Inbox, MailMinus, PenLine, Tag, TriangleAlert } from "lucide-react";
import { Avatar } from "../../Avatar";
import { formatList, formatNumber } from "../../i18n/format";
import { PLACES } from "../places";
import type { Account, Label, Unread } from "../types";

interface Props {
  phone?: boolean;
  slot: HTMLElement | null;
  senders: string[];
  account: string;
  accounts: Account[];
  counts: Unread;
  subs: boolean;
  q: string;
  box: string;
  boxUnread: number;
  /** The account whose labels are shown: the one picked, or the only one. */
  one: string;
  labels: Record<string, Label[]>;
  notify: boolean;
  alerts: () => void;
  go: (patch: { box?: string; account?: string }) => void;
  onWrite: () => void;
  onSubs: () => void;
  onSettings: () => void;
}

export function MailNav(props: Props) {
  const { phone, slot, senders, account, accounts, counts, subs, q, box, boxUnread, one, labels } = props;
  const { notify, alerts, go, onWrite, onSubs, onSettings } = props;
  const { t } = useTranslation("mail");
  const nav = (
    <nav className="mail-nav">
      {!phone && (
        <button
          className="btn primary mail-write"
          disabled={!senders.length}
          title={senders.length ? t("nav.writeTip") : t("nav.reconnectTip")}
          onClick={onWrite}
        >
          <PenLine /> <span>{t("nav.write")}</span>
        </button>
      )}
      {accounts.length > 1 && !phone && (
        <>
          <button
            className={`mail-place${account ? "" : " on"}`}
            title={t("nav.allInboxes")}
            onClick={() => go({ account: "" })}
          >
            <Inbox />
            <span>{t("nav.allInboxes")}</span>
            {counts.total > 0 && <b>{formatNumber(counts.total)}</b>}
          </button>
          {accounts.map((a) => (
            <button
              key={a.email}
              className={`mail-place acct${account === a.email ? " on" : ""}`}
              title={a.readOnly ? t("nav.readOnlyAccountTip", { email: a.email }) : a.email}
              onClick={() => go({ account: a.email })}
            >
              <Avatar name={a.email} />
              <span>
                {a.email.split("@")[0]}
                <small>{a.email.split("@")[1]}</small>
              </span>
              {(counts.by[a.email] || 0) > 0 && <b>{counts.by[a.email]}</b>}
            </button>
          ))}
          <hr />
        </>
      )}
      {PLACES.map(([id, , key, Icon]) => (
        <button
          key={id}
          className={`mail-place${!subs && !q && box === id ? " on" : ""}`}
          title={t(key)}
          onClick={() => go({ box: id })}
        >
          <Icon />
          <span>{t(key)}</span>
          {id === "INBOX" && boxUnread > 0 && <b>{formatNumber(boxUnread)}</b>}
        </button>
      ))}
      <button className={`mail-place${subs ? " on" : ""}`} title={t("nav.subscriptions")} onClick={onSubs}>
        <MailMinus />
        <span>{t("nav.subscriptions")}</span>
      </button>
      {one && (labels[one] || []).length > 0 && (
        <>
          <hr />
          {(labels[one] || []).map((l) => (
            <button
              key={l.id}
              className={`mail-place${!q && box === l.id ? " on" : ""}`}
              title={l.name}
              onClick={() => go({ box: l.id })}
            >
              <Tag />
              <span>{l.name}</span>
            </button>
          ))}
        </>
      )}
      <span className="fill" />
      {accounts.some((a) => a.readOnly) && (
        <button
          className="mail-place warn"
          title={t("nav.readOnlyTip", {
            emails: formatList(accounts.filter((a) => a.readOnly).map((a) => a.email)),
          })}
          onClick={onSettings}
        >
          <TriangleAlert />
          <span>{t("nav.readOnly")}</span>
        </button>
      )}
      <button className="mail-place" title={notify ? t("nav.alertsOnTip") : t("nav.alertsOffTip")} onClick={alerts}>
        {notify ? <Bell /> : <BellOff />}
        <span>{notify ? t("nav.alertsOn") : t("nav.alertsOff")}</span>
      </button>
    </nav>
  );
  return phone ? (slot ? createPortal(nav, slot) : null) : nav;
}
