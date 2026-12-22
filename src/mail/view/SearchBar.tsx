// Mail's search bar: Gmail's own search words (with suggestions), or (Ask) a description the chat looks for; on the
// phone also the way to the places and to the accounts.
import { Inbox, Menu, Search, Sparkles, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { aiOn } from "../../side";
import { Avatar } from "../../Avatar";
import { MailSearchInput } from "../search/MailSearchInput";
import type { Account, Label } from "../types";

interface Props {
  phone?: boolean;
  smart: boolean;
  setSmart: (f: (on: boolean) => boolean) => void;
  typed: string;
  setTyped: (typed: string) => void;
  q: string;
  setQ: (q: string) => void;
  search: () => void;
  go: (patch: { box?: string; account?: string }) => void;
  account: string;
  accounts: Account[];
  labels: Record<string, Label[]>;
  onBurger: () => void;
  onAccounts: () => void;
}

export function SearchBar(props: Props) {
  const { phone, smart, setSmart, typed, setTyped, q, setQ, search, go, account, accounts, labels } = props;
  const { onBurger, onAccounts } = props;
  const { t } = useTranslation("mail");
  return (
    <form
      className={`mail-search${smart ? " smart" : ""}`}
      onSubmit={(e) => {
        e.preventDefault();
        search();
      }}
    >
      {phone ? (
        <button
          type="button"
          className="icon-btn mail-burger"
          aria-label={t("nav.places")}
          title={t("nav.places")}
          onClick={onBurger}
        >
          <Menu />
        </button>
      ) : smart ? (
        <Sparkles />
      ) : (
        <Search />
      )}
      <MailSearchInput
        value={typed}
        onChange={(v) => {
          setTyped(v);
          if (!v && !smart) setQ("");
        }}
        enabled={!smart}
        accounts={account ? [account] : accounts.map((a) => a.email)}
        labels={[...new Set((account ? labels[account] || [] : Object.values(labels).flat()).map((l) => l.name))]}
        placeholder={smart ? t("search.smartPlaceholder") : t("search.placeholder")}
      />
      {(typed || (q && !smart)) && (
        <button type="button" className="icon-btn" title={t("search.clearTip")} onClick={() => go({})}>
          <X />
        </button>
      )}
      {aiOn() && (
        <button
          type="button"
          className={`mail-smart${smart ? " on" : ""}`}
          title={smart ? t("search.smartOnTip") : t("search.smartOffTip")}
          onClick={() => {
            setSmart((on) => !on);
            document.querySelector<HTMLInputElement>(".mail-search input")?.focus();
          }}
        >
          <Sparkles /> {t("search.smart")}
        </button>
      )}
      {phone && accounts.length > 0 && (
        <button
          type="button"
          className="mail-acct-btn"
          aria-label={t("nav.accounts")}
          title={account || (accounts.length > 1 ? t("nav.allInboxes") : accounts[0].email)}
          onClick={onAccounts}
        >
          {account || accounts.length === 1 ? (
            <Avatar name={account || accounts[0].email} />
          ) : (
            <span className="avatar all">
              <Inbox />
            </span>
          )}
        </button>
      )}
    </form>
  );
}
