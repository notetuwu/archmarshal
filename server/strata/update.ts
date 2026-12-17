// Updating Strata with its own updater, as one of the programs Settings → Updates keeps current.
import { cardHeld } from "../gamestate";
import { programUpdate } from "../program-update";
import { jsonOf, killTree, localPort, spawnStrata, strata, strataBin } from "./cli";
import { specOf } from "./customs";
import { downloadNow, strataModelsDir } from "./download";
import { install } from "./install";
import { launchProcess } from "./adopt";
import { launch } from "./launch";
import { ctxPlans } from "./plan";
import { chatsAtWork, serving, strataUse } from "./serving";
import { cache, live } from "./state";
import { jobName } from "./status";
import { stopStrata } from "./control";

// ---- Updating Strata ----------------------------------------------------------------------------------------------------
// Strata's own updater: it reads the signed feed of its latest release, puts a newer Terminal and engine beside the ones
// that are there, and switches only after they started. Models and settings are untouched.

/** What `update --check` says is newer: the Terminal ("build", what `--version` calls it) and the engines. */
export function strataNewer(report: any): string[] {
  const out: string[] = [];
  if (report?.control?.status === "available") out.push(`build ${report.control.offered}`);
  if (report?.engine?.status === "available") out.push(`engine ${report.engine.offered?.version}`);
  for (const s of Array.isArray(report?.shape_engines) ? report.shape_engines : [])
    if (s?.status === "available") out.push(`${s.title || s.shape} engine ${s.offered}`);
  return out;
}
/** "0.2.29 (build 0.1.78)", as `--version` says both. */
const fullVersion = async () => {
  const said = (await strata(["--version"], 15_000)).out;
  const own = said.match(/\d+\.\d+\.\d+/)?.[0] || "",
    build = said.match(/build ([\d.]+)/)?.[1];
  return own && build ? `${own} (build ${build})` : own;
};
/** Why an update's command failed, in Strata's words. */
const saidWrong = (d: any, r: { code: number; out: string; err: string }) =>
  String(
    d?.error?.message ||
      (Array.isArray(d?.results)
        ? d.results
            .filter((x: any) => x?.status === "failed")
            .map((x: any) => x.error)
            .join(" ")
        : "") ||
      r.err.trim().slice(-400) ||
      r.out.trim().slice(-400) ||
      `Strata stopped (exit code ${r.code}).`,
  );

/** `strata update`, telling each step; throws what went wrong. */
function runUpdate(tell: (step: string, pct: number | null) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawnStrata(["update", "--yes", "--output", "jsonl"]);
    let buffer = "",
      out = "",
      err = "",
      stuck: ReturnType<typeof setTimeout>;
    // (Its test start of a new version can take ten minutes on a slow virus scanner: stopped only after 20 of silence.)
    const alive = () => {
      clearTimeout(stuck);
      stuck = setTimeout(() => {
        err = "Strata's update said nothing for 20 minutes, so it was stopped.";
        killTree(child);
      }, 20 * 60_000);
    };
    alive();
    child.stdout?.on("data", (c: Buffer) => {
      alive();
      const text = c.toString("utf8");
      out = (out + text).slice(-20_000);
      const lines = (buffer + text).split(/\r?\n/);
      buffer = lines.pop()!;
      for (const line of lines) {
        const e = jsonOf(line);
        if (e?.event === "progress")
          tell(
            e.label ? `Downloading ${e.label}…` : "Downloading…",
            Number.isFinite(Number(e.percent)) ? Number(e.percent) : null,
          );
        else if (e?.event && e.message) tell(String(e.message), null);
      }
    });
    child.stderr?.on("data", (c: Buffer) => {
      alive();
      err = (err + c.toString("utf8")).slice(-4000);
    });
    child.on("error", (e) => {
      clearTimeout(stuck);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(stuck);
      const d = jsonOf(out);
      if (code === 0 && d?.ok !== false) return resolve();
      reject(new Error(saidWrong(d, { code: code ?? -1, out, err })));
    });
  });
}

export const strataUpdate = programUpdate({
  key: "strata",
  managed: () => !!strataBin() && !!localPort(),
  canRun: true,
  command: "strata update",
  installed: fullVersion,
  async versions() {
    const installed = await fullVersion(),
      r = await strata(["update", "--check", "--output", "json"], 90_000),
      d = jsonOf(r.out);
    if (!d?.ok) throw new Error(saidWrong(d, r));
    const newer = strataNewer(d);
    return { installed, latest: newer.join(", "), newer: newer.length > 0 };
  },
  async blocked() {
    if (install.phase === "running") return "Strata is being installed.";
    if (live.stopping) return "Strata is stopping its model. Try again in a moment.";
    const job = live.job;
    if (job?.phase === "running")
      return `Strata is ${job.file ? "downloading" : "starting"} ${jobName(job)}. Update when it's done, or cancel it.`;
    // (One started in a terminal or by Strata's own app: seen by its file growing, or its program running.)
    const file = downloadNow(await strataModelsDir(), 0)?.file;
    if (file && !(job?.phase === "paused" && job.file === file))
      return "Strata is downloading a model. Update when it's done.";
    if (await launchProcess()) return "Strata is getting or starting a model. Update when it's done.";
    if (chatsAtWork()) return "A chat is working with Strata. Update when it's done, or stop it.";
    if ((await strataUse())?.busy) return "Strata is answering a request. Update when it's done.";
    return "";
  },
  async update(tell) {
    // The model that's loaded is taken out for it, and started again afterwards, also when the update failed.
    const served = (await serving())[0] || "",
      spec = served ? await specOf(served) : null;
    if (served) {
      tell(`Stopping ${served}…`, null);
      await stopStrata();
    }
    try {
      tell("Updating…", null);
      await runUpdate(tell);
    } finally {
      cache.version = null;
      cache.installed = null;
      cache.catalog = null;
      cache.dataDir = null;
      ctxPlans.clear();
      if (spec && !cardHeld()) launch(spec.family, spec.model, false, served);
    }
  },
});
