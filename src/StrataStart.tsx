// Strata serves one model at a time, and starting one takes a while (it is read from the disk onto the graphics
// card). While that happens, a line at the top of the message box says so, with how far it is and a way to cancel:
// after a model that wasn't running was picked in the model menu, or when a message was sent to a model that had been
// stopped for being unused. A message sent meanwhile waits on the server and is answered once the model is there.
// One look at Strata is shared by every chat on the page (the wide one, the small one beside an app, a project's).
import { useEffect, useState, useSyncExternalStore } from "react";
import { Joystick, LoaderCircle, TriangleAlert, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api, post } from "./api";
import { shortModel } from "./modelName";
import { formatNumber } from "./i18n/format";
import type { StrataStatus } from "../shared/strata";
import { downloadLine } from "./strataWords";

/** GET /api/strata/now: what Strata is doing (shared/strata.ts, the same answer every view shows), and `running`: a
 *  model is loaded. `job`: the model being got or started (or the last one that was). */
export interface StrataNow extends StrataStatus {
  running: boolean;
  job: {
    family: string;
    model: string;
    id: string;
    phase: "running" | "paused" | "done" | "error";
    line: string;
    pct: number | null;
    downloading: boolean;
    error: string;
    started: number;
    /** Bytes of the download here and in all, and a second. */ done?: number;
    total?: number;
    rate?: number;
  } | null;
}

let now: StrataNow | null = null,
  timer: ReturnType<typeof setTimeout> | undefined,
  watchers = 0;
const told = new Set<() => void>();
async function look() {
  clearTimeout(timer);
  try {
    now = await api<StrataNow>("/api/strata/now");
  } catch (e) {
    (window as any).__strataErr = String(e); /* the server is starting again: asked again below */
  }
  (window as any).__strata = { now, watchers, told: told.size };
  for (const tell of told) tell();
  // Every second while a model is got, started or stopped; else now and then, to notice a start made elsewhere (a
  // message that was sent to a stopped model, a chat's tool, another tab). Not at all while nobody shows it.
  const moving = now && (now.state === "downloading" || now.state === "starting" || now.state === "stopping");
  if (watchers) timer = setTimeout(look, moving ? 1000 : document.hidden ? 20_000 : 4000);
}
/** Look at Strata now (something was just started or stopped from this page). */
export function strataLook() {
  void look();
}
/** What Strata is doing, kept up to date while `on` (a Strata model is the chat's, Settings shows Strata, the model
 *  menu is open). One look for all of them, so they never disagree. */
export function useStrataNow(on: boolean): StrataNow | null {
  useEffect(() => {
    if (!on) return;
    if (!watchers++) void look();
    return () => {
      if (!--watchers) clearTimeout(timer);
    };
  }, [on]);
  return useSyncExternalStore(
    (tell) => {
      told.add(tell);
      return () => {
        told.delete(tell);
      };
    },
    () => now,
  );
}

/** A model's name as the line says it: "qwen4-35b-a3b-balanced" stays; from the settings it's the size ("Balanced"). */
const nameOf = (job: NonNullable<StrataNow["job"]>) => shortModel(job.id || job.model);
/** Strata's own last line, without the marks and paths that mean nothing here; "" when it says nothing worth showing. */
function said(line: string): string {
  // ("Loading the model… 15 s": the seconds are counted here, from the start.)
  const s = line
    .replace(/\s+/g, " ")
    .replace(/[.…\s]*\d+ s$/, "")
    .trim();
  return !s || s === "Starting…" || /^loading the model/i.test(s) || s.length > 110 ? "" : s.replace(/[.…]+$/, "");
}

/** `model`: the chat's model ("strata::…" for one of Strata's; nothing shows for any other). */
export function StrataStart({ model }: { model: string }) {
  const { t } = useTranslation("settings");
  const mine = model.startsWith("strata::"),
    strata = useStrataNow(mine),
    job = strata?.job;
  const [secs, setSecs] = useState(0);
  /** A start that failed is said until it's dismissed, and only when this page saw it start. */
  const [seen, setSeen] = useState(0),
    [gone, setGone] = useState(0);
  const starting = mine && job?.phase === "running";
  useEffect(() => {
    if (starting && job) setSeen(job.started);
  }, [starting, job?.started]);
  useEffect(() => {
    if (!starting || !job) return;
    const tick = () => setSecs(Math.max(0, Math.round((Date.now() - job.started) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [starting, job?.started]);
  if (mine && strata?.game && !strata.serving.length && !starting)
    return (
      <div className="cp-usage" role="status">
        <Joystick />
        <span>
          <b>{strata.game.name ? t("strataStart.game", { name: strata.game.name }) : t("strataStart.gameByHand")}</b>{" "}
          {t("strataStart.gameMore")}
        </span>
        <button
          type="button"
          className="link-btn"
          onClick={() =>
            post("/api/games/anyway", {})
              .catch(() => {})
              .finally(strataLook)
          }
        >
          {t("strataStart.anyway")}
        </button>
      </div>
    );
  if (!mine || !job) return null;

  if (starting) {
    // Downloading: how far, as Settings and the model menu say it (the whole download). Else Strata's own words (loading…).
    const down = strata?.download && !strata.download.paused ? strata.download : null;
    const share = (p: number) => formatNumber(p / 100, { style: "percent", maximumFractionDigits: 0 });
    const pct = down
      ? down.total
        ? share(Math.min(100, (down.done / down.total) * 100))
        : ""
      : job.pct != null
        ? share(job.pct)
        : "";
    const words = down ? downloadLine(down) : said(job.line);
    return (
      <div className="cp-usage cp-starting" role="status" title={t("strataStart.tip")}>
        <LoaderCircle className="spin" />
        <span>
          <b>
            {down
              ? t("strataStart.downloading", { model: nameOf(job) })
              : t("strataStart.starting", { model: nameOf(job) })}
          </b>{" "}
          {[pct, words, down ? "" : t("strataStart.seconds", { count: secs })].filter(Boolean).join(" · ")}
        </span>
        <button
          type="button"
          className="link-btn"
          title={t("strataStart.cancelTip")}
          onClick={() =>
            post("/api/strata/stop", {})
              .catch(() => {})
              .finally(strataLook)
          }
        >
          {t("common:actions.cancel")}
        </button>
      </div>
    );
  }
  if (job.phase === "error" && job.error !== "Cancelled" && job.started === seen && gone !== job.started)
    return (
      <div className="cp-usage" role="status">
        <TriangleAlert />
        <span>
          <b>{t("strataStart.failed", { model: nameOf(job) })}</b> {job.error} {t("strataStart.failedMore")}
        </span>
        <button type="button" title={t("common:actions.dismiss")} onClick={() => setGone(job.started)}>
          <X />
        </button>
      </div>
    );
  return null;
}
