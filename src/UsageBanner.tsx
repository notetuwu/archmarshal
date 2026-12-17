// A warning at the top of the chat's message box while the picked model's usage is critical: a limit or credit nearly
// or fully used (the Claude plan's limits, a Gemini model's requests for the day, an OpenRouter key's credit; the
// server knows which, limits.ts). Dismissed with ✕, it comes back when it changes. As in the trip planner's chats.
import { useEffect, useState } from "react";
import { TriangleAlert, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatDateTime, formatTime } from "./i18n/format";
import { api } from "./api";
import { run } from "./commands";

interface Notice {
  level: "warn" | "out";
  text: string;
  resetsAt?: number;
  url?: string;
}
const DISMISSED = "archmarshal-usage-dismissed";
/** How often the usage is asked again while the window is in view. */
const EVERY_MS = 60_000;

/** "18:00", or with the day when it isn't today ("Tue, 1 Dec, 18:00"). */
function resetTime(at: number) {
  const d = new Date(at),
    today = d.toDateString() === new Date().toDateString();
  return today
    ? formatTime(d)
    : formatDateTime(d, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/** `after`: changes when an answer has finished (it used some of the limit: asked again). */
export function UsageBanner({ model, after }: { model: string; after: number }) {
  const { t } = useTranslation("chat");
  const [n, setN] = useState<Notice | null>(null);
  // Asked again every minute while the window is in view (other chats and programs use the plan too), and at once
  // when it comes back into view.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const again = () => document.visibilityState === "visible" && setTick((x) => x + 1);
    const timer = window.setInterval(again, EVERY_MS);
    document.addEventListener("visibilitychange", again);
    window.addEventListener("focus", again);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("focus", again);
    };
  }, []);
  const [gone, setGone] = useState(() => {
    try {
      return sessionStorage.getItem(DISMISSED) || "";
    } catch {
      return "";
    }
  });
  useEffect(() => {
    if (!model) {
      setN(null);
      return;
    }
    let mine = true;
    api<{ notice: Notice | null }>(`/api/usage?model=${encodeURIComponent(model)}`)
      .then((r) => {
        if (mine) setN(r.notice);
      })
      .catch(() => {
        if (mine) setN(null);
      });
    return () => {
      mine = false;
    };
  }, [model, after, tick]);
  // The same warning (its words, level and reset) stays dismissed; the amounts in it ("€134.88 of €150.00") change
  // with every look, so they don't count.
  const key = n ? `${n.level}|${n.text.replace(/[\d.,]+/g, "#")}|${n.resetsAt || ""}` : "";
  if (!n || key === gone) return null;
  return (
    <div className={`cp-usage ${n.level}`} role="status">
      <TriangleAlert />
      <span>
        {n.text}
        {n.resetsAt ? ` · ${t("usage.resets", { time: resetTime(n.resetsAt) })}` : ""} ·{" "}
        <a
          href="#usage"
          role="button"
          onClick={(e) => {
            e.preventDefault();
            run("settings.usage");
          }}
        >
          {t("usage.view")}
        </a>
      </span>
      <button
        type="button"
        title={t("common:actions.dismiss")}
        onClick={() => {
          try {
            sessionStorage.setItem(DISMISSED, key);
          } catch {
            /* private window */
          }
          setGone(key);
        }}
      >
        <X />
      </button>
    </div>
  );
}
