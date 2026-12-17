// The heading of Mail → Subscriptions: how many senders (and how many left already), the filter, and a new scan.
import { RefreshCw, Search, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatNumber } from "../../i18n/format";

interface Props {
  /** How many senders there are, once known. */
  count: number | null;
  doneCount: number;
  filter: string;
  setFilter: (f: string) => void;
  loading: boolean;
  busy: boolean;
  onRescan: () => void;
}

export function SubsHead({ count, doneCount, filter, setFilter, loading, busy, onRescan }: Props) {
  const { t } = useTranslation("mail");
  return (
    <div className="mail-list-head">
      <b>{t("subs.title")}</b>
      {count !== null && (
        <span>
          {doneCount ? t("subs.sendersLeft", { count, left: formatNumber(doneCount) }) : t("subs.senders", { count })}
        </span>
      )}
      <span className="fill" />
      <label className="subs-filter">
        <Search />
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder={t("subs.filterPlaceholder")}
          spellCheck={false}
        />
        {filter && (
          <button className="icon-btn" title={t("common:actions.clear")} onClick={() => setFilter("")}>
            <X />
          </button>
        )}
      </label>
      <button className="icon-btn" title={t("subs.rescanTip")} disabled={loading || busy} onClick={onRescan}>
        <RefreshCw className={loading ? "spin" : ""} />
      </button>
    </div>
  );
}
