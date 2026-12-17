// On the phone, Mail's accounts in a sheet: all inboxes, each account with its unread, and the way to manage them.
import { Check, Inbox } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Avatar } from "../../Avatar";
import { formatNumber } from "../../i18n/format";
import { PhoneSheet } from "../../phone/Sheet";
import type { Account, Unread } from "../types";

interface Props {
  account: string;
  accounts: Account[];
  counts: Unread;
  go: (patch: { account: string }) => void;
  onClose: () => void;
  onSettings: () => void;
}

export function AccountSheet({ account, accounts, counts, go, onClose, onSettings }: Props) {
  const { t } = useTranslation("mail");
  return (
    <PhoneSheet title={t("nav.accounts")} onClose={onClose}>
      <div className="ph-card mail-accts">
        {accounts.length > 1 && (
          <button
            type="button"
            className={`mail-acct${account ? "" : " on"}`}
            onClick={() => {
              go({ account: "" });
              onClose();
            }}
          >
            <span className="avatar all">
              <Inbox />
            </span>
            <span className="grow">
              <b>{t("nav.allInboxes")}</b>
            </span>
            {counts.total > 0 && <i>{formatNumber(counts.total)}</i>}
            {!account && <Check className="tick" />}
          </button>
        )}
        {accounts.map((a) => (
          <button
            type="button"
            key={a.email}
            className={`mail-acct${account === a.email || accounts.length === 1 ? " on" : ""}`}
            onClick={() => {
              go({ account: a.email });
              onClose();
            }}
          >
            <Avatar name={a.email} />
            <span className="grow">
              <b>{a.email}</b>
              {a.readOnly && <small>{t("nav.readOnly")}</small>}
            </span>
            {(counts.by[a.email] || 0) > 0 && <i>{formatNumber(counts.by[a.email])}</i>}
            {(account === a.email || accounts.length === 1) && <Check className="tick" />}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="btn mail-acct-more"
        onClick={() => {
          onClose();
          onSettings();
        }}
      >
        {t("nav.manageAccounts")}
      </button>
    </PhoneSheet>
  );
}
