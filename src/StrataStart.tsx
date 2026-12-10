// Strata serves one model at a time, and starting one takes a while (it is read from the disk onto the graphics
// card). While that happens, a line at the top of the message box says so, with how far it is and a way to cancel:
// after a model that wasn't running was picked in the model menu, or when a message was sent to a model that had been
// stopped for being unused. A message sent meanwhile waits on the server and is answered once the model is there.
// One look at Strata is shared by every chat on the page (the wide one, the small one beside an app, a project's).
import { useEffect, useState, useSyncExternalStore } from "react";
import { LoaderCircle, TriangleAlert, X } from "lucide-react";
import { api, post } from "./api";

/** GET /api/strata/now. `job`: the model being got or started (or the last one that was). */
export interface StrataNow {
  running: boolean; serving: string[]; busy: boolean; stopsAt: number; managed: boolean;
  job: { family: string; model: string; id: string; phase: "running" | "paused" | "done" | "error"; line: string; pct: number | null; downloading: boolean; error: string; started: number; /** Bytes of the download here and in all, and a second. */ done?: number; total?: number; rate?: number } | null;
}

let now: StrataNow | null = null, timer: ReturnType<typeof setTimeout> | undefined, watchers = 0;
const told = new Set<() => void>();
async function look() {
  clearTimeout(timer);
  try { now = await api<StrataNow>("/api/strata/now"); } catch { /* the server is starting again: asked again below */ }
  for (const tell of told) tell();
  // Every second while a model starts; else now and then, to notice a start made elsewhere (a message that was sent
  // to a stopped model, the settings, another tab). Not at all while nobody shows it.
  if (watchers) timer = setTimeout(look, now?.job?.phase === "running" ? 1000 : document.hidden ? 20_000 : 4000);
}
/** Look at Strata now (something was just started or stopped from this page). */
export function strataLook() { void look(); }
/** What Strata is doing, kept up to date while `on` (a Strata model is the chat's). */
export function useStrataNow(on: boolean): StrataNow | null {
  useEffect(() => {
    if (!on) return;
    if (!watchers++) void look();
    return () => { if (!--watchers) clearTimeout(timer); };
  }, [on]);
  return useSyncExternalStore((tell) => { told.add(tell); return () => { told.delete(tell); }; }, () => now);
}

/** A model's name as the line says it: "qwen4-35b-a3b-balanced" stays; from the settings it's the size ("Balanced"). */
const nameOf = (job: NonNullable<StrataNow["job"]>) => job.id || job.model;
/** Strata's own last line, without the marks and paths that mean nothing here; "" when it says nothing worth showing. */
function said(line: string): string {
  // ("Loading the model… 15 s": the seconds are counted here, from the start.)
  const s = line.replace(/\s+/g, " ").replace(/[.…\s]*\d+ s$/, "").trim();
  return !s || s === "Starting…" || s.length > 110 ? "" : s.replace(/[.…]+$/, "");
}

/** `model`: the chat's model ("strata::…" for one of Strata's; nothing shows for any other). */
export function StrataStart({ model }: { model: string }) {
  const mine = model.startsWith("strata::"), strata = useStrataNow(mine), job = strata?.job;
  const [secs, setSecs] = useState(0);
  /** A start that failed is said until it's dismissed, and only when this page saw it start. */
  const [seen, setSeen] = useState(0), [gone, setGone] = useState(0);
  const starting = mine && job?.phase === "running";
  useEffect(() => { if (starting && job) setSeen(job.started); }, [starting, job?.started]);
  useEffect(() => {
    if (!starting || !job) return;
    const tick = () => setSecs(Math.max(0, Math.round((Date.now() - job.started) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [starting, job?.started]);
  if (!mine || !job) return null;

  if (starting) {
    // Downloading: how far, as the Settings page says it (the whole download). Else Strata's own words (loading…).
    const gb = (n: number) => (n / 1e9).toFixed(1), down = job.downloading && job.total ? job : null;
    const pct = down ? `${Math.min(100, Math.round((down.done! / down.total!) * 100))}%` : job.pct != null ? `${Math.round(job.pct)}%` : "";
    const words = down ? `${gb(down.done!)} of ${gb(down.total!)} GB${down.rate ? ` · ${Math.round(down.rate / 1e6)} MB/s` : ""}` : said(job.line);
    return (
      <div className="cp-usage cp-starting" role="status" title="Strata serves one model at a time and has to load it first. A message you send now waits, and is answered as soon as the model is there.">
        <LoaderCircle className="spin" />
        <span><b>{job.downloading ? "Getting" : "Starting"} {nameOf(job)}…</b> {[words, pct && !words.includes(pct) ? pct : "", `${secs} s`].filter(Boolean).join(" · ")}</span>
        <button type="button" className="link-btn" title="Give the start up. Strata then serves no model until one is started." onClick={() => post("/api/strata/stop", {}).catch(() => {}).finally(strataLook)}>Cancel</button>
      </div>
    );
  }
  if (job.phase === "error" && job.error !== "Cancelled" && job.started === seen && gone !== job.started) return (
    <div className="cp-usage" role="status">
      <TriangleAlert />
      <span><b>{nameOf(job)} didn't start.</b> {job.error} Settings → Local models → Strata shows more.</span>
      <button type="button" title="Dismiss" onClick={() => setGone(job.started)}><X /></button>
    </div>
  );
  return null;
}
