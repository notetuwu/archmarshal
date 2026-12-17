// What the Settings page and the line above a chat's box are told of Strata (GET /api/strata and /api/strata/now).
import fs from "node:fs";
import path from "node:path";
import { gpuInfo } from "../ollama";
import { readSettings } from "../store";
import { SUGGESTED } from "../strata-hf";
import { catalog, type CatalogModel } from "./catalog";
import { localPort, servedContext, strataBin, strataContext, strataUrl } from "./cli";
import { customOf, customs, specOf } from "./customs";
import { stopsAt } from "./idle";
import { INSTALL_COMMAND, install } from "./install";
import { installedModels, serving, strataVersion, up } from "./serving";
import { live } from "./state";
import { strataStatus } from "./status";

/** Everything Settings → Local models → Strata shows. */
export async function strataInfo() {
  const installed = !!strataBin(),
    isUp = await up();
  const [ver, models, names, gpu, cat, context] = await Promise.all([
    installed ? strataVersion() : "",
    installedModels(),
    isUp ? serving() : [],
    gpuInfo(),
    installed ? catalog() : { models: [] as CatalogModel[], whole: false },
    isUp ? servedContext() : 0,
  ]);
  const have = new Set(models.map((m) => m.id.toLowerCase())),
    job = live.job;
  return {
    installed,
    version: ver,
    running: isUp,
    serving: names,
    url: strataUrl(),
    managed: !!localPort(),
    gpu,
    // The context the running model has, and the one a model is started with (they differ after the setting changed).
    context,
    wanted: strataContext(),
    models: [
      ...(await Promise.all(models.map(async (m) => ({ ...m, ...(await specOf(m.id)), custom: !!customOf(m.id) })))),
      // (Builds got from Hugging Face that Strata's own list doesn't name: they're here all the same.)
      ...customs()
        .filter((c) => !have.has(c.label.toLowerCase()) && fs.existsSync(c.path))
        .map((c) => ({
          id: c.label,
          problem: "",
          dir: path.dirname(c.path),
          family: "",
          model: c.label,
          custom: true,
        })),
    ],
    // Builds others made, to get from Hugging Face (uncensored ones of the family Strata runs).
    suggested: SUGGESTED,
    customs: customs().map((c) => ({ label: c.label, repo: c.repo, file: c.file })),
    // Strata's catalog for this computer; `whole` false: it couldn't be read, and only the Qwen4 builds are listed.
    catalog: cat.models.map((m) => ({ ...m, installed: m.installed || have.has(m.id.toLowerCase()) })),
    catalogWhole: cat.whole,
    last: readSettings().ai.strataModel,
    // When the model is stopped if it stays unused (0: it isn't), and after how many minutes that is.
    stopsAt: isUp ? await stopsAt() : 0,
    idle: readSettings().ai.strataIdle,
    job: job && (({ log, ...rest }) => ({ ...rest, log: log.slice(-6) }))(job),
    // What it's doing, as every other view says it (strataStatus).
    status: await strataStatus(),
    install: { ...install, command: INSTALL_COMMAND, canRun: process.platform === "win32" },
  };
}

/** The little that changes from second to second, for the line above a chat's message box while a model starts. */
export async function strataNowInfo() {
  const status = await strataStatus(),
    job = live.job;
  return {
    ...status,
    running: status.state === "running",
    job: job && {
      family: job.family,
      model: job.model,
      id: job.id || "",
      phase: job.phase,
      line: job.line,
      pct: job.pct,
      downloading: !!job.file,
      error: job.error,
      started: job.started,
      // (The same figures the Settings page shows: the whole download where the catalog knows its size, else this file.)
      done: job.file ? (job.allTotal ? job.allDone || 0 : job.done) : 0,
      total: job.file ? job.allTotal || job.total : 0,
      rate: job.rate || 0,
    },
  };
}
