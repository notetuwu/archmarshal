// Mail's list of conversations: the place (or search) with its unread and when it was last looked at, the
// conversations, a placeholder while it loads, and the way to older ones.
import type { MouseEvent } from "react";
import { Archive, Inbox, Mail, MailOpen, Paperclip, RefreshCw, Star, Trash2, TriangleAlert, Undo2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Avatar } from "../../Avatar";
import { openMenu, type Entry } from "../../ContextMenu";
import { formatNumber, formatTime } from "../../i18n/format";
import { when } from "../format";
import type { Account, Full, Page, Thread } from "../types";
import type { MailActions } from "./useMailActions";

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
  /** The place shown (Gmail's label), what can be moved, and doing it. */ box: string;
  canWrite: (email: string) => boolean;
  move: MailActions["move"];
}

export function ThreadList(props: Props) {
  const { placeShown, boxUnread, checked, loading, error, load, list, thread, q, account, accounts } = props;
  const { onOpen, onSettings, box, canWrite, move } = props;
  const { t } = useTranslation("mail");
  /** What can be done with one from the list; where it is decides between archive, restore and the like. */
  const menu = (e: MouseEvent, x: Thread) => {
    const to = (action: string) => () => void move(x, action),
      moves: Entry[] =
        box === "TRASH"
          ? [{ icon: Undo2, label: t("read.restoreTip"), run: to("untrash") }]
          : box === "SPAM"
            ? [{ icon: Inbox, label: t("read.notSpamTip"), run: to("notspam") }]
            : [
                box === "INBOX" && !q && { icon: Archive, label: t("list.archive"), run: to("archive") },
                { icon: Trash2, label: t("list.bin"), run: to("trash") },
              ];
    openMenu(e, [
      { icon: MailOpen, label: t("list.open"), run: () => onOpen({ account: x.account, id: x.id }) },
      ...(canWrite(x.account)
        ? [
            "-" as const,
            !x.unread && { icon: Mail, label: t("read.markUnreadTip"), run: to("unread") },
            {
              icon: Star,
              label: t(x.starred ? "read.unstarTip" : "read.starTip"),
              run: to(x.starred ? "unstar" : "star"),
            },
            ...moves,
          ]
        : []),
    ]);
  };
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
            onContextMenu={(e) => menu(e, x)}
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
