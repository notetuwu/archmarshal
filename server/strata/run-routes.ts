// The routes that start a model: one picked in a chat's menu, the last one run, the one that runs started again,
// and getting and running one by its name (with what that would do, first).
import { gameMode } from "../gamestate";
import { readSettings } from "../store";
import { jsonOf, sameName, strata } from "./cli";
import { specOf } from "./customs";
import { isHere } from "./control";
import { getCustom, launch } from "./launch";
import { launchArgs } from "./plan";
import { chatsAtWork, installedModels, serving, strataUse } from "./serving";
import { live, type Send } from "./state";
import { jobName } from "./status";

const WORD = /^[\w.\-]{1,60}$/;

/** /api/strata/use, start, restart, plan and run; anything else is not found. */
export async function runRoutes(p: string, body: any, send: Send) {
  // A model picked in a chat's menu that isn't the one running: Strata is started with it (in place of the one that
  // runs). 409 with `busy` when the running one is answering somebody; `force` switches all the same.
  if (p === "/api/strata/use") {
    const known = (await installedModels()).find((m) => sameName(m.id, String(body?.id || "")));
    if (!known) return send(404, { error: "That model isn't installed in Strata (anymore)." });
    if (known.problem) return send(400, { error: `Strata can't run ${known.id}: ${known.problem}` });
    const job = live.job;
    if (job?.phase === "running")
      return job.id && sameName(job.id, known.id)
        ? send(202, { ok: true })
        : send(409, { error: `Strata is busy with ${job.model}. Wait for it, or cancel it.` });
    const names = await serving();
    if (names.some((n: string) => sameName(n, known.id))) return send(200, { ok: true, running: true });
    if (names.length && body?.force !== true && ((await strataUse())?.busy || chatsAtWork()))
      return send(409, { error: "Strata is answering something right now.", busy: true });
    const spec = await specOf(known.id);
    launch(spec.family, spec.model, true, known.id);
    return send(202, { ok: true });
  }
  // Start, from the model menu's Strata heading: the model last run here (else the first installed one), when none runs.
  if (p === "/api/strata/start") {
    if (live.job?.phase === "running") return send(202, { ok: true, model: jobName(live.job) });
    if ((await serving()).length) return send(200, { ok: true, running: true });
    const [f, m] = readSettings().ai.strataModel.split("/");
    if (m && (await isHere(f, m))) {
      launch(f, m, false);
      return send(202, { ok: true, model: m });
    }
    const first = (await installedModels()).find((x) => !x.problem);
    if (!first) return send(409, { error: "Strata has no model yet. Get one under Settings → Local models → Strata." });
    const spec = await specOf(first.id);
    launch(spec.family, spec.model, false, first.id);
    return send(202, { ok: true, model: first.id });
  }
  // The model that runs now, started again (the "it may be stuck" hint of a chat, and the button in the settings): it
  // lays itself out anew on the memory that's free now. (Before the model's name is checked: this one is sent none.)
  if (p === "/api/strata/restart") {
    if (live.job?.phase === "running")
      return send(409, { error: `Strata is busy with ${live.job.model}. Wait for it, or cancel it.` });
    // (The one that runs, which another copy of Archmarshal or a terminal may have started; else the one last run here.)
    const runs = (await serving())[0],
      known = runs && (await installedModels()).find((x) => sameName(x.id, runs) && !x.problem);
    const [f, m] = known
      ? await specOf(known.id).then((x) => [x.family, x.model])
      : readSettings().ai.strataModel.split("/");
    if (!f || !m) return send(400, { error: "No Strata model was run here yet." });
    if (!known && !(await isHere(f, m)))
      return send(409, {
        error: `${m} isn't installed any more. Pick another model under Settings → Local models → Strata.`,
      });
    launch(f, m, true, runs, true);
    return send(202, { ok: true, model: m });
  }
  const family = String(body?.family || "").trim(),
    model = String(body?.model || "").trim();
  if (!WORD.test(model) || (family && !WORD.test(family)))
    return send(400, {
      error:
        "That isn't a model name. Strata's names look like Compact, Balanced or q2_0, with the family before it if several have that size.",
    });
  // What getting and running it would do: its full name, its size and what would be downloaded. Strata names the
  // models it has when the name is wrong.
  if (p === "/api/strata/plan") {
    const r = await strata([...launchArgs(family, model), "--plan", "--output", "json"], 90_000),
      d = jsonOf(r.out);
    if (!d?.ok)
      return send(400, {
        error: String(d?.error?.message || r.err.trim() || "Strata couldn't work that out.").slice(0, 900),
      });
    const plan = d.plan || {};
    return send(200, {
      family: String(plan.model?.family || family),
      model: String(plan.model?.model || model),
      title: String(plan.model?.title || model),
      sizeGb: Number(plan.model?.model_gb) || 0,
      download: String(plan.download?.text || ""),
      warnings: (Array.isArray(plan.warnings) ? plan.warnings : []).map(String).slice(0, 6),
    });
  }
  if (p === "/api/strata/run") {
    if (live.job?.phase === "running")
      return send(409, { error: `Strata is busy with ${live.job.model}. Wait for it, or cancel it.` });
    // (Resume of a build Archmarshal was getting itself: it goes on with the file.)
    const hf = live.job?.phase === "paused" ? live.job.hf : undefined;
    if (hf && sameName(live.job!.model, model)) {
      void getCustom(hf.repo, hf.file, hf.size, live.job!.model);
      return send(202, { ok: true });
    }
    // (Run was pressed while a game has the card: that is "Load anyway".)
    gameMode.anyway = true;
    launch(family, model, true);
    return send(202, { ok: true });
  }
  send(404, { error: "Not found" });
}
