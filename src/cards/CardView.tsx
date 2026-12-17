// A card in the chat, drawn from its data: its head, chips, figures, bars, map, rows, text and buttons; a button that
// calls the app sends it to the server and shows the card it answers with.
import { askConfirm } from "../Ask";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowRight, Download, MessageCircleQuestion, TriangleAlert } from "lucide-react";
import type { Action, Card, Row } from "../../shared/protocol";
import type { ActionResult } from "../../shared/types";
import { post } from "../api";
import { screenNow } from "../appViews";
import { Avatar } from "../Avatar";
import { AppIcon } from "../icons";
import { act, type CardHost } from "./act";
import { Chips } from "./Chips";
import { MapView } from "./MapView";

export function CardView({ card: first, host }: { card: Card; host: CardHost }) {
  const { t } = useTranslation("chat");
  const [card, setCard] = useState(first);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const { app } = host;
  // (A card saved before cards were described as data.)
  if (!card?.title)
    return (
      <div className="card">
        <div className="card-head">
          <p>{t("card.old")}</p>
        </div>
      </div>
    );

  const press = async (a: Action, key: string, row?: number, index = 0) => {
    setError("");
    if (!app) return setError(t("card.noApp"));
    if (act(a, { appId: app.id, proxy: app.proxy, title: card.title, host })) return;
    if (a.do !== "call" || (a.confirm && !(await askConfirm({ ask: a.confirm })))) return;
    setBusy(key);
    try {
      const r = await post<ActionResult>("/api/action", {
        chatId: host.chatId,
        partId: host.partId,
        ...(row == null ? {} : { row }),
        index,
        model: host.model,
        screen: screenNow(),
      });
      if (r.card) setCard(r.card);
      host.onAppChanged(app.id);
      if (r.open !== undefined) host.onOpenApp(app.id, r.open);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy("");
  };
  const Buttons = ({ actions, row }: { actions?: Action[]; row?: number }) =>
    actions?.length ? (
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
    ) : null;

  const rows = card.rows || [],
    limit = card.rowsShown || 8,
    shown = all ? rows : rows.slice(0, limit);
  const top = Math.max(1, ...(card.bars || []).map((b) => Number(b.value) || 0));
  const RowView = ({ r, i }: { r: Row; i: number }) => (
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
            <Buttons actions={r.actions} row={i} />
          </span>
        )}
      </div>
    </li>
  );

  return (
    <div className="card">
      <div className="card-head">
        {card.avatar && <Avatar name={String(card.avatar)} big />}
        <div className="fill">
          <span className="app">
            <AppIcon name={app?.icon} /> {[app?.name, card.kicker].filter(Boolean).join(" · ")}
          </span>
          <h3>{card.title}</h3>
          {card.text && <p>{card.text}</p>}
        </div>
      </div>
      {!!card.chips?.length && (
        <div className="chips">
          <Chips chips={card.chips} />
        </div>
      )}
      {!!card.stats?.length && (
        <div
          className="money-grid"
          style={{ gridTemplateColumns: `repeat(${Math.min(4, card.stats.length)}, minmax(0, 1fr))` }}
        >
          {card.stats.map((s, i) => (
            <div className="stat" key={i}>
              <small>{s.label}</small>
              <b>{s.value}</b>
              {s.note && <span className={s.tone === "warn" ? "warn" : "muted"}>{s.note}</span>}
            </div>
          ))}
        </div>
      )}
      {!!card.bars?.length && (
        <div className="bars">
          {card.bars.map((b, i) => (
            <div className="bar" key={i}>
              <span>{b.label}</span>
              <i>
                <em style={{ width: `${((Number(b.value) || 0) / top) * 100}%` }} />
              </i>
              <b>{b.text}</b>
            </div>
          ))}
        </div>
      )}
      {(card.map || rows.length > 0) && (
        <div className={card.map && rows.length ? "route-body" : "plain-body"}>
          {card.map && <MapView map={card.map} />}
          {rows.length > 0 && (
            <ol className={`stays${card.map ? "" : " wide"}`}>
              {shown.map((r, i) => (
                <RowView key={i} r={r} i={i} />
              ))}
            </ol>
          )}
        </div>
      )}
      {card.body && <pre className="mail-text">{card.body}</pre>}
      {(card.note || card.status || card.actions?.length || rows.length > limit || error) && (
        <div className="card-foot">
          {card.status && (
            <span className={`chip${card.status.tone ? ` ${card.status.tone}` : ""}`}>{card.status.text}</span>
          )}
          {rows.length > limit && (
            <button className="link-btn" onClick={() => setAll((a) => !a)}>
              {all ? t("card.showFewer") : t("card.showAll", { count: rows.length })}
            </button>
          )}
          {card.note && <small>{card.note}</small>}
          {error && (
            <small className="warn">
              <TriangleAlert style={{ verticalAlign: "-0.15em" }} /> {error}
            </small>
          )}
          <span className="fill" />
          <Buttons actions={card.actions} />
        </div>
      )}
    </div>
  );
}
