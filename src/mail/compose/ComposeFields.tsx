// The compose window's fields: who it's from (the account, when there's a choice), to, cc and bcc (suggesting
// people), and the subject.
import { useTranslation } from "react-i18next";
import { Addresses } from "./Addresses";
import type { Contact, Draft } from "./types";

interface Props {
  d: Draft;
  accounts: string[];
  /** It answers, passes on or continues an email: the account can't change. */
  fixed: boolean;
  from: (account: string) => void;
  set: (patch: Partial<Draft>) => void;
  contacts: Contact[];
  more: boolean;
  setMore: (more: boolean) => void;
}

export function ComposeFields({ d, accounts, fixed, from, set, contacts, more, setMore }: Props) {
  const { t } = useTranslation("mail");
  return (
    <div className="compose-fields">
      <div className="compose-row">
        <span>{t("compose.from")}</span>
        {accounts.length > 1 && !fixed ? (
          <div className="pills">
            {accounts.map((a) => (
              <button key={a} className={d.account === a ? "on" : ""} onClick={() => from(a)}>
                {a}
              </button>
            ))}
          </div>
        ) : (
          <span className="muted">{d.account}</span>
        )}
      </div>
      <label className="compose-row">
        <span>{t("compose.to")}</span>
        <Addresses
          name="to"
          value={d.to}
          onChange={(to) => set({ to })}
          contacts={contacts}
          placeholder={t("compose.toPlaceholder")}
        />
        {!more && (
          <button type="button" className="link-btn" onClick={() => setMore(true)}>
            {t("compose.ccBcc")}
          </button>
        )}
      </label>
      {more && (
        <label className="compose-row">
          <span>{t("compose.cc")}</span>
          <Addresses value={d.cc} onChange={(cc) => set({ cc })} contacts={contacts} />
        </label>
      )}
      {more && (
        <label className="compose-row">
          <span>{t("compose.bcc")}</span>
          <Addresses value={d.bcc} onChange={(bcc) => set({ bcc })} contacts={contacts} />
        </label>
      )}
      <label className="compose-row">
        <span>{t("compose.subject")}</span>
        <input value={d.subject} onChange={(e) => set({ subject: e.target.value })} />
      </label>
    </div>
  );
}
