// A card in the chat: whatever an app's tool returned to show, described as data (shared/protocol.ts) and drawn here
// in the person's theme. Nothing in this file knows any particular app.
import { askConfirm } from "./Ask";
import { useEffect, useRef, useState } from "react";
import * as L from "leaflet";
import { useTranslation } from "react-i18next";
import { ArrowRight, Download, MessageCircleQuestion, TriangleAlert } from "lucide-react";
import type { Action, Card, CardMap, Chip, Row } from "../shared/protocol";
import type { ActionResult, AppInfo, Focus } from "../shared/types";
import { post } from "./api";
import { screenNow } from "./appViews";
import { Avatar } from "./Avatar";
import { AppIcon } from "./icons";

export interface CardHost {
  chatId: string;
  partId: string;
  model: string;
  /** The app the card is from (undefined when it's no longer added). */
  app?: AppInfo;
  onOpenApp: (id: string, target?: unknown) => void;
  onFocus: (focus: Focus) => void;
  onSay: (text: string) => void;
  /** A button changed something in the app: its page, if open, should read its data again. */
  onAppChanged: (id: string) => void;
}

/** What a button does when it needs no call to the app: show the app's page, pin something as what the chat is about,
 *  say something as the person, or download. True when it was one of these. (Also used by the notice above the
 *  message box, SkillNotice.tsx, so its buttons do exactly what a card's do.) */
export function act(
  a: Action,
  on: { appId: string; proxy?: string; title: string; host: Pick<CardHost, "onOpenApp" | "onFocus" | "onSay"> },
): boolean {
  if (a.do === "open") on.host.onOpenApp(on.appId, a.target);
  else if (a.do === "ask")
    on.host.onFocus({ app: on.appId, label: String(a.focus?.label || on.title), value: a.focus?.value });
  else if (a.do === "say") on.host.onSay(String(a.text || ""));
  else if (a.do === "download") {
    if (on.proxy && String(a.path || "").startsWith("/")) window.location.href = on.proxy + a.path;
  } else return false;
  return true;
}

const dot = (cls: string, size: number) =>
  L.divIcon({
    className: "",
    html: `<div class="${cls}"></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });

/** Points and lines on a map; the colours come from the theme (CSS), so it follows it. */
function MapView({ map }: { map: CardMap }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!el.current) return;
    const m = L.map(el.current, { zoomControl: false, scrollWheelZoom: false }).setView([48, 10], 4);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(m);
    el.current.addEventListener("click", () => m.scrollWheelZoom.enable(), { once: true });
    const all: L.LatLngExpression[] = [],
      ok = (lat: unknown, lng: unknown) =>
        typeof lat === "number" && typeof lng === "number" && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
    for (const line of map.lines || []) {
      const pts = (line.points || []).filter((p) => ok(p?.[0], p?.[1]));
      if (pts.length > 1) {
        L.polyline(pts, {
          className: line.quiet ? "trip-line" : "route-line",
          weight: line.quiet ? 2 : 3,
          opacity: 0.9,
          ...(line.dashed ? { dashArray: line.quiet ? "4 6" : "7 7" } : {}),
        }).addTo(m);
        all.push(...pts);
      }
    }
    const pins = (map.points || []).filter((p) => p.kind === "pin").length;
    for (const p of (map.points || []).filter((p) => ok(p.lat, p.lng))) {
      const at: L.LatLngTuple = [p.lat, p.lng];
      all.push(at);
      const icon =
        p.kind === "pin"
          ? L.divIcon({
              className: "",
              html: `<div class="stay-pin"><b>${Number(p.n) || ""}</b></div>`,
              iconSize: [26, 26],
              iconAnchor: [13, 26],
            })
          : dot(p.kind === "start" ? "start-dot" : "via-dot", p.kind === "start" ? 14 : 10);
      const marker = L.marker(at, { icon, ...(p.kind === "pin" ? { zIndexOffset: 1000 } : {}) }).addTo(m);
      if (p.label)
        marker.bindTooltip(
          String(p.label).slice(0, 80),
          p.kind === "pin" ? { direction: "right", offset: [12, -14], permanent: pins <= 8 } : {},
        );
    }
    if (all.length) m.fitBounds(L.latLngBounds(all).pad(0.15), { maxZoom: 11, animate: false });
    // The card may be laid out after the map was made (a chat opened from the sidebar): measure again.
    const seen = new ResizeObserver(() => m.invalidateSize());
    seen.observe(el.current);
    return () => {
      seen.disconnect();
      m.remove();
    };
  }, [map]);
  return <div className="route-map" ref={el} />;
}

const Chips = ({ chips }: { chips?: Chip[] }) =>
  chips?.length ? (
    <>
      {chips.map((c, i) => (
        <span key={i} className={`chip${c.tone ? ` ${c.tone}` : ""}`}>
          {c.text}
        </span>
      ))}
    </>
  ) : null;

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
