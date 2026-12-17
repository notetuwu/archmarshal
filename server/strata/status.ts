// What Strata is doing, said one way everywhere: off, downloading or starting a model, running, stopping, failed.
import type { StrataDownload, StrataState, StrataStatus } from "../../shared/strata";
import { gameMode, cardHeld } from "../gamestate";
import { readSettings } from "../store";
import { limitBytes } from "../strata-net";
import { localPort, sameName, strataBin } from "./cli";
import { stopsAt } from "./idle";
import { chatsAtWork, health, serving, strataUse } from "./serving";
import { cache, live, type Job } from "./state";

// ---- What it's doing, said one way everywhere ---------------------------------------------------------------------------

/** The name a job's model goes by: the name Strata will serve it as (from the catalog when it was asked for by its size). */
export const jobName = (job: Job) =>
  job.id ||
  cache.catalog?.models.find((m) => sameName(m.model, job.model) && (!job.family || m.family === job.family))?.id ||
  job.model;
/** The download of a job, as every view shows it: the whole model where the catalog knows its size, else this file. */
function downloadOf(job: Job | null): StrataDownload | null {
  if (!job || !job.file || (job.phase !== "running" && job.phase !== "paused")) return null;
  const whole = !!job.allTotal,
    done = whole ? job.allDone || 0 : job.done,
    total = whole ? job.allTotal! : job.total;
  const rate = job.phase === "running" ? job.rate : 0;
  return {
    model: jobName(job),
    file: job.file,
    nth: job.nth || 1,
    done,
    total,
    rate,
    left: rate > 0 ? Math.max(0, (total - done) / rate) : 0,
    limit: job.proxied ? limitBytes() : 0,
    paused: job.phase === "paused",
    whole,
  };
}
/** What Strata is doing, one answer for Settings, the model menu, the line above a chat's box and the chat's tools:
 *  off, downloading or starting a model (with how far), running one, stopping, or that the last start failed.
 *  "Running" means a model is loaded and answers; Strata's server is up a while before that (reading the model onto
 *  the card), which is "starting". */
export async function strataStatus(): Promise<StrataStatus> {
  const installed = !!strataBin(),
    managed = installed && !!localPort();
  const [names, h, use] = await Promise.all([serving(), health(), strataUse()]);
  if (names.length) live.lastServed = names[0];
  const job = live.job,
    recent = (j: Job) => Date.now() - (j.ended || j.started) < 30 * 60_000;
  let state: StrataState,
    model = "";
  if (live.stopping) {
    state = "stopping";
    model = names[0] || h?.model || live.lastServed || "";
  } else if (job?.phase === "running") {
    state = job.file ? "downloading" : "starting";
    model = jobName(job);
  } else if (job?.phase === "paused") {
    state = "paused";
    model = jobName(job);
  } else if (names.length) {
    state = "running";
    model = names[0];
  }
  // (Its server answers, the model isn't listed: being loaded, by a start made elsewhere. Or its list was slow for a
  // moment while it answers: then it says it's loaded.)
  else if (h) {
    state = h.loaded ? "running" : "starting";
    model = h.model || live.lastServed || "";
  } else if (use) {
    state = "starting";
    model = live.lastServed || "";
  } else if (job?.phase === "error" && job.error !== "Cancelled" && recent(job)) {
    state = "failed";
    model = jobName(job);
  } else state = installed || !localPort() ? "off" : "absent";
  const [lastFamily, lastModel] = readSettings().ai.strataModel.split("/");
  const last = lastModel
    ? cache.installed?.models.find(
        (m) =>
          !m.problem &&
          cache.catalog?.models.some(
            (c) => sameName(c.id, m.id) && sameName(c.model, lastModel) && (!lastFamily || c.family === lastFamily),
          ),
      )?.id || lastModel
    : "";
  return {
    state,
    model,
    installed,
    managed,
    last,
    serving: names,
    busy: !!use?.busy || (names.length > 0 && chatsAtWork()),
    stopsAt: state === "running" ? await stopsAt() : 0,
    ...(cardHeld() ? { game: { name: gameMode.name } } : {}),
    line: job?.phase === "running" ? job.line : "",
    started: job?.phase === "running" || job?.phase === "paused" ? job.started : 0,
    error: state === "failed" && job ? job.error : "",
    download: downloadOf(job),
    limit: limitBytes(),
  };
}
