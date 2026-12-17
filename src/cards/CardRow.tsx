// A card's buttons and one of its rows (CardView.tsx): components of their own, so they keep their elements while
// the card is drawn again (made inside the card, each drawing made them anew and remounted them).
import { useTranslation } from "react-i18next";
import { ArrowRight, Download, MessageCircleQuestion } from "lucide-react";
import type { Action, Row } from "../../shared/protocol";
import { Avatar } from "../Avatar";
import { Chips } from "./Chips";

/** What a press is given: the action, its key (which button shows "working"), the row it's on and its place. */
export type Press = (a: Action, key: string, row?: number, index?: number) => void;

/** The buttons of the card (row left out) or of one of its rows. */
export function CardButtons({
  actions,
  row,
  busy,
  press,
}: {
  actions?: Action[];
  row?: number;
  busy: string;
  press: Press;
}) {
  const { t } = useTranslation("chat");
  if (!actions?.length) return null;
  return (
    <>
      {actions.map((a, i) => {
        const key = `${row ?? "c"}-${i}`,
          small = row != null;
        return (
          <button
            key={i}
            className={small ? "link-btn" : `btn${a.primary ? " primary" : ""}`}
            disabled={!!busy}
            onClick={() => press(a, key, row, i)}
          >
            {a.do === "download" && <Download />}
            {a.do === "ask" && <MessageCircleQuestion />}
            {busy === key ? t("card.working") : a.label}
            {(a.do === "open" || (a.do === "call" && a.primary)) && <ArrowRight />}
          </button>
        );
      })}
    </>
  );
}

/** A row of the card's list: its badge or face, title (a link when it has one), chips, lines and buttons. */
export function CardRow({ r, i, busy, press }: { r: Row; i: number; busy: string; press: Press }) {
  return (
    <li className={r.avatar ? "badged faced" : r.badge ? "badged" : ""}>
      {r.avatar ? (
        <Avatar name={String(r.avatar)} />
      ) : (
        r.badge && <span className="n">{String(r.badge).slice(0, 3)}</span>
      )}
      <div>
        <div className="row-top">
          <b className={r.quiet ? "quiet" : ""}>
            {r.link && /^https?:\/\//i.test(r.link) ? (
              <a href={r.link} target="_blank" rel="noreferrer">
                {r.title}
              </a>
            ) : (
              r.title
            )}{" "}
            <Chips chips={r.chips} />
          </b>
          {r.right && <span className="when">{r.right}</span>}
        </div>
        {r.sub && <span className="row-sub">{r.sub}</span>}
        {(r.lines || []).filter(Boolean).map((l, n) => (
          <small key={n}>{l}</small>
        ))}
        {!!r.actions?.length && (
          <span className="trip-acts">
            <CardButtons actions={r.actions} row={i} busy={busy} press={press} />
          </span>
        )}
      </div>
    </li>
  );
}
