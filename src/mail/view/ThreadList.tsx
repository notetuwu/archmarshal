// Mail's list of conversations: the place (or search) with its unread and when it was last looked at, the
// conversations, a placeholder while it loads, and the way to older ones.
import { Paperclip, RefreshCw, Star, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Avatar } from "../../Avatar";
import { formatNumber, formatTime } from "../../i18n/format";
import { when } from "../format";
import type { Account, Full, Page } from "../types";

interface Props {
  placeShown: string;
  boxUnread: number;
  checked: number;
  loading: boolean;
  error: string;
  load: (more?: string) => void;
  list: Page | null;
  thread: Full | null;
  q: string;
  account: string;
  accounts: Account[];
  onOpen: (o: { account: string; id: string }) => void;
  onSettings: () => void;
}

export function ThreadList(props: Props) {
  const { placeShown, boxUnread, checked, loading, error, load, list, thread, q, account, accounts } = props;
  const { onOpen, onSettings } = props;
  const { t } = useTranslation("mail");
  return (
    <div className="mail-list">
      <div className="mail-list-head">
        <b>{placeShown}</b>
        {boxUnread > 0 && <span>{t("list.unread", { count: boxUnread })}</span>}
        <span className="fill" />
        {!!checked && <small title={t("list.checkedTip")}>{formatTime(checked)}</small>}
        <button className="icon-btn" title={t("common:actions.refresh")} onClick={() => load()}>
          <RefreshCw className={loading ? "spin" : ""} />
        </button>
      </div>
      <div className="mail-items">
        {error && (
          <p className="warn mail-note">
            <TriangleAlert style={{ verticalAlign: "-0.15em" }} /> {error}{" "}
            <button className="link-btn" onClick={onSettings}>
              {t("list.settings")}
            </button>
          </p>
        )}
        {list?.threads.map((x, i) => (
          <button
            key={`${x.account}-${x.id}`}
            className={`mail-item${x.unread ? " unread" : ""}${thread?.id === x.id && thread.account === x.account ? " on" : ""}`}
            onClick={() => onOpen({ account: x.account, id: x.id })}
          >
            <Avatar
              name={
                x.from
                  .split(",")
                  .map((s) => s.trim())
                  .filter((s) => s !== "me")
                  .at(-1) || "me"
              }
            />
            <span className="who">
              <b>
                {x.from}
                {x.count > 1 && <i> {formatNumber(x.count)}</i>}
              </b>
              {x.draft && <em>{t("list.draft")}</em>}
              {x.starred && <Star className="starred" />}
              {x.attachment && <Paperclip />}
              <time>{when(x.date)}</time>
            </span>
            <span className="subject">{x.subject}</span>
            <small>{x.snippet}</small>
            {accounts.length > 1 && !account && <small className="acct">{x.account}</small>}
          </button>
        ))}
        {list && !list.threads.length && !error && !loading && (
          <div className="empty">{q ? t("list.noResults") : t("list.empty")}</div>
        )}
        {!list && !error && (
          <div className="mail-wait" aria-busy="true" aria-label={t("list.loading")}>
            {[0, 1, 2, 3, 4, 5, 6].map((n) => (
              <div key={n} className="mail-wait-row">
                <i className="av" />
                <span>
                  <i />
                  <i />
                  <i />
                </span>
              </div>
            ))}
          </div>
        )}
        {list?.next && (
          <button className="btn small mail-more" disabled={loading} onClick={() => load(list.next)}>
            {loading ? t("list.loadingMore") : t("list.older")}
          </button>
        )}
      </div>
    </div>
  );
}
