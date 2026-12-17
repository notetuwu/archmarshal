// A commit pointed at in the graph: a card with its whole message, who and when, its hash and refs.
import { useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { ArrowDownToLine, ArrowUpFromLine } from "lucide-react";
import { ago } from "../../../api";
import { formatDateTime } from "../../../i18n/format";
import type { GraphCommit } from "../../git-types";
import { H } from "./common";
import { Chips } from "./lanes";

/** A commit pointed at: its whole message, who and when, its hash and refs. */
export function CommitCard({
  c,
  x,
  y,
  upstream,
  incoming,
  outgoing,
}: {
  c: GraphCommit;
  x: number;
  y: number;
  upstream: string;
  incoming: boolean;
  outgoing: boolean;
}) {
  const { t } = useTranslation("codeTools");
  const el = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const d = el.current;
    if (!d) return;
    const w = d.offsetWidth,
      h = d.offsetHeight;
    d.style.left = `${Math.max(6, Math.min(x, window.innerWidth - w - 6))}px`;
    d.style.top = `${y + h > window.innerHeight - 6 ? Math.max(6, y - h - H - 4) : y}px`;
    d.style.visibility = "visible";
  }, [x, y]);
  return createPortal(
    <div ref={el} className="menu gt-card" role="tooltip" style={{ left: x, top: y, visibility: "hidden" }}>
      <b>{c.subject || t("history.noMessage")}</b>
      {c.body && <p>{c.body}</p>}
      <div className="gt-card-meta">
        <span>
          {c.author}
          {c.email ? ` <${c.email}>` : ""}
        </span>
        <span>
          {formatDateTime(c.at)} ({ago(c.at)})
        </span>
        <code>{c.id}</code>
      </div>
      {(c.refs.length > 0 || incoming || outgoing) && (
        <div className="gt-card-refs">
          <Chips c={c} upstream={upstream} all />
          {incoming && (
            <span className="gt-flow in">
              <ArrowDownToLine /> {t("history.incoming")}
            </span>
          )}
          {outgoing && (
            <span className="gt-flow out">
              <ArrowUpFromLine /> {t("history.outgoing")}
            </span>
          )}
        </div>
      )}
    </div>,
    document.body,
  );
}
