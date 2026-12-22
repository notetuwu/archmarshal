// What the apps are busy with (shared/activity.ts): told by their pages (postMessage, App/ passes it on here) and
// by their servers (server-sent events from /api/activity/events). Shown as a filling ring where an app's dot is in
// the sidebar, and as the island: a pill at the top of the page while the person is looking at something else.
import { sharedEvents } from "./sharedEvents";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { type Activity, LINGER, cleanActivity } from "../shared/activity";
import type { AppInfo } from "../shared/types";
import { AppIcon } from "./icons";

const key = (a: { app: string; id: string }) => `${a.app}\n${a.id}`;

export function useActivity() {
  const [all, setAll] = useState<Record<string, Activity>>({});
  const ends = useRef(new Map<string, number>());
  const drop = useCallback((k: string) => {
    clearTimeout(ends.current.get(k));
    ends.current.delete(k);
    setAll((was) => {
      if (!(k in was)) return was;
      const { [k]: _gone, ...rest } = was;
      return rest;
    });
  }, []);
  const put = useCallback(
    (a: Activity) => {
      const k = key(a);
      clearTimeout(ends.current.get(k));
      ends.current.set(
        k,
        window.setTimeout(() => drop(k), LINGER[a.state]),
      );
      setAll((was) => ({ ...was, [k]: a }));
    },
    [drop],
  );

  // The servers' side, as it changes (EventSource connects again by itself after a restart of the portal).
  useEffect(() => {
    const src = sharedEvents("/api/activity/events");
    src.onmessage = (e) => {
      let ev: any;
      try {
        ev = JSON.parse(e.data);
      } catch {
        return;
      }
      if (ev.type === "all") {
        setAll((was) => Object.fromEntries(Object.entries(was).filter(([, a]) => a.from === "page")));
        (ev.list as Activity[]).forEach(put);
      }
      if (ev.type === "set" && ev.activity) put(ev.activity);
      if (ev.type === "clear") drop(key(ev));
      // (What the chat's mail tools ask Mail to do comes the same way: src/mailDesk.ts.)
      if (ev.type === "mail-desk" && ev.cmd) window.dispatchEvent(new CustomEvent("mail-desk", { detail: ev.cmd }));
      // (And what the island over the screen asks of the conversation: src/voice/talk/store.ts.)
      if (ev.type === "overlay-act" && ev.act) window.dispatchEvent(new CustomEvent("overlay-act", { detail: ev.act }));
    };
    return () => src.close();
  }, [put, drop]);

  /** A page's message ({ type: "portal-activity", … }) from the app `app`. */
  const fromPage = useCallback(
    (app: string, data: unknown) => {
      const got = cleanActivity(app, "page", data);
      if (!got) return;
      if ("clear" in got) drop(key({ app, id: got.clear }));
      else put(got);
    },
    [put, drop],
  );
  /** A page that loaded again (or went away) takes what it was showing with it. */
  const pageGone = useCallback((app: string) => {
    setAll((was) => {
      for (const [k, a] of Object.entries(was))
        if (a.app === app && a.from === "page") clearTimeout(ends.current.get(k));
      return Object.fromEntries(Object.entries(was).filter(([, a]) => !(a.app === app && a.from === "page")));
    });
  }, []);

  // Newest first; per app, the one to show in the sidebar (running before finished).
  const list = useMemo(() => Object.values(all).sort((a, b) => b.at - a.at), [all]);
  const byApp = useMemo(() => {
    const out: Record<string, Activity> = {};
    for (const a of list) if (!out[a.app] || (out[a.app].state !== "running" && a.state === "running")) out[a.app] = a;
    return out;
  }, [list]);
  return { list, byApp, fromPage, pageGone };
}

/** The ring that fills as an app gets on (it turns when how far isn't known); a tick when done, a mark on an error. */
export function ActivityRing({ a, size = 16 }: { a: Activity; size?: number }) {
  if (a.state === "done")
    return (
      <span className="act-ring done" title={a.label}>
        <Check />
      </span>
    );
  if (a.state === "error")
    return (
      <span className="act-ring error" title={a.detail || a.label}>
        <TriangleAlert />
      </span>
    );
  const r = 7,
    c = 2 * Math.PI * r;
  return (
    <span
      className={`act-ring${a.progress == null ? " spin" : ""}`}
      style={{ width: size, height: size }}
      title={`${a.label}${a.progress != null ? ` · ${Math.round(a.progress * 100)}%` : ""}${a.detail ? `\n${a.detail}` : ""}`}
    >
      <svg viewBox="0 0 18 18">
        <circle cx="9" cy="9" r={r} className="track" />
        <circle
          cx="9"
          cy="9"
          r={r}
          className="fill"
          strokeDasharray={`${(a.progress ?? 0.28) * c} ${c}`}
          transform="rotate(-90 9 9)"
        />
      </svg>
    </span>
  );
}

/** The island: the newest activity of an app that isn't on screen, as a pill at the top; hovered, it shows the line
 *  more and the others. Clicked, it opens the app. */
export function ActivityIsland({
  list,
  apps,
  hiddenApp,
  onOpen,
}: {
  list: Activity[];
  apps: AppInfo[];
  hiddenApp: string;
  onOpen: (app: string) => void;
}) {
  const { t } = useTranslation("common");
  const shown = list.filter((a) => a.app !== hiddenApp);
  const [wide, setWide] = useState(false);
  if (!shown.length) return null;
  const top = shown[0],
    others = shown.slice(1),
    app = (id: string) => apps.find((x) => x.id === id);
  const pct = (a: Activity) =>
    a.state === "done"
      ? t("activity.done")
      : a.state === "error"
        ? t("activity.failed")
        : a.progress != null
          ? `${Math.round(a.progress * 100)}%`
          : "";
  return (
    <div
      className={`island ${top.state}${wide ? " wide" : ""}`}
      onMouseEnter={() => setWide(true)}
      onMouseLeave={() => setWide(false)}
    >
      <button
        className="island-main"
        onClick={() => onOpen(top.app)}
        title={t("activity.openTip", { app: app(top.app)?.name || top.app })}
      >
        <span className="island-icon">
          <AppIcon name={app(top.app)?.icon} />
        </span>
        <span className="island-text">
          <b>{top.label}</b>
          {wide && top.detail && <small>{top.detail}</small>}
        </span>
        {pct(top) && <span className="island-pct">{pct(top)}</span>}
        <ActivityRing a={top} size={20} />
        {!wide && others.length > 0 && <span className="island-more">+{others.length}</span>}
      </button>
      {wide &&
        others.map((a) => (
          <button key={key(a)} className="island-row" onClick={() => onOpen(a.app)}>
            <span className="island-icon">
              <AppIcon name={app(a.app)?.icon} />
            </span>
            <span className="island-text">
              <b>{a.label}</b>
              {a.detail && <small>{a.detail}</small>}
            </span>
            {pct(a) && <span className="island-pct">{pct(a)}</span>}
            <ActivityRing a={a} />
          </button>
        ))}
    </div>
  );
}
