// The routes of /api/strata: see the top of index.ts.
import fs from "node:fs";
import { REPO, listRepo } from "../strata-hf";
import { errMsg, killTree, localPort, strataBin } from "./cli";
import { customLabel, customOf, customs } from "./customs";
import { strataInfo, strataNowInfo } from "./info";
import { INSTALL_COMMAND, installStrata } from "./install";
import { getCustom, launch } from "./launch";
import { contextPlan } from "./plan";
import { removeModel } from "./remove";
import { runRoutes } from "./run-routes";
import { endJob, live, stopServed, type Send } from "./state";
import { strataUpdate } from "./update";

/** /api/strata…: see the top of index.ts. `body` is the request's JSON (null for a GET). */
export async function handleStrata(method: string, p: string, body: any, send: Send) {
  if (method === "GET" && p === "/api/strata") return send(200, await strataInfo());
  if (method === "GET" && p === "/api/strata/update") return send(200, await strataUpdate.status());
  // The little that changes from second to second, for the line above a chat's message box while a model starts.
  if (method === "GET" && p === "/api/strata/now") {
    return send(200, await strataNowInfo());
  }
  if (method !== "POST") return send(404, { error: "Not found" });
  if (p === "/api/strata/update") {
    const why = await strataUpdate.start();
    return why ? send(409, { error: why }) : send(202, { ok: true });
  }
  if (p === "/api/strata/update/check") return send(200, await strataUpdate.status(true));
  if (strataUpdate.running() && p !== "/api/strata/context-plan")
    return send(409, { error: "Strata is being updated." });
  if (p === "/api/strata/install") {
    if (process.platform !== "win32") return send(400, { error: `Run this in a terminal: ${INSTALL_COMMAND}` });
    installStrata();
    return send(200, { ok: true });
  }
  // What a context size would mean for the next start (see contextPlan). Changes nothing.
  if (p === "/api/strata/context-plan") {
    const context = Math.round(Number(body?.context));
    if (!(context >= 4096 && context <= 8388608)) return send(400, { error: "A context size is 4k to 8192k tokens." });
    return send(200, { plan: localPort() ? await contextPlan(context) : null });
  }
  if (!strataBin()) return send(409, { error: "Strata isn't installed yet." });
  if (!localPort())
    return send(409, {
      error: "Strata's address in Settings is another computer: models are started and stopped there.",
    });
  // Paused: the download's program is ended, and the job stays, with how far it was. Strata keeps the finished pieces
  // beside the file (up to 16 pieces under way, about half a gigabyte, are fetched again), so Resume, which is Run
  // again, goes on from there.
  if (p === "/api/strata/pause") {
    if (live.job?.phase === "running" && live.job.hf && live.abort) {
      live.job.phase = "paused";
      live.job.rate = 0;
      live.job.ended = Date.now();
      live.abort.abort();
      return send(200, { ok: true });
    }
    if (live.job?.phase !== "running" || !live.child) return send(409, { error: "Nothing is downloading." });
    live.job.phase = "paused";
    live.job.rate = 0;
    live.job.ended = Date.now();
    killTree(live.child);
    live.child = null;
    return send(200, { ok: true });
  }
  if (p === "/api/strata/stop") {
    if (live.job?.phase === "paused") {
      endJob(live.job, "Cancelled");
      return send(200, { ok: true });
    }
    if (live.job?.phase === "running") endJob(live.job, "Cancelled");
    if (live.abort) {
      live.abort.abort();
      live.abort = undefined;
    }
    if (live.child) {
      killTree(live.child);
      live.child = null;
    }
    const r = await stopServed();
    return r.code === 0
      ? send(200, { ok: true })
      : send(500, { error: (r.err || r.out).trim().slice(-300) || "Strata couldn't stop it." });
  }
  // Builds others made: a repository's model files, with their sizes, and getting one (then it starts in Strata).
  if (p === "/api/strata/hf/list") {
    const repo = String(body?.repo || "")
      .trim()
      .replace(/^https?:\/\/huggingface\.co\//i, "")
      .replace(/\/+$/, "");
    try {
      const have = customs();
      return send(200, {
        repo,
        files: (await listRepo(repo)).map((f) => {
          const label = customLabel(repo, f.quant);
          return { ...f, label, here: have.some((c) => c.label === label && fs.existsSync(c.path)) };
        }),
      });
    } catch (e) {
      return send(400, { error: errMsg(e) });
    }
  }
  if (p === "/api/strata/hf/get") {
    const repo = String(body?.repo || ""),
      file = String(body?.file || "");
    if (!REPO.test(repo)) return send(400, { error: "That isn't a Hugging Face repository." });
    if (live.job?.phase === "running")
      return send(409, { error: `Strata is busy with ${live.job.model}. Wait for it, or cancel it.` });
    let found;
    try {
      found = (await listRepo(repo)).find((f) => f.file === file);
    } catch (e) {
      return send(400, { error: errMsg(e) });
    }
    if (!found) return send(404, { error: `${file} isn't a model file of ${repo}.` });
    const label = customLabel(repo, found.quant);
    // (Got before: started, not downloaded again.)
    const had = customOf(label);
    if (had && fs.existsSync(had.path)) {
      launch("", label, true, label);
      return send(202, { ok: true, model: label });
    }
    void getCustom(repo, file, found.size, label);
    return send(202, { ok: true, model: label });
  }
  if (p === "/api/strata/remove") return removeModel(body, send);
  return runRoutes(p, body, send);
}
