// Taking a model away entirely (POST /api/strata/remove): a build got from Hugging Face with its file, or an installed
// model with its run config, its settings and the files only it names.
import fs from "node:fs";
import path from "node:path";
import { readSettings, writeSettings } from "../store";
import { sameName, strata } from "./cli";
import { customOf, customs, saveCustoms, specOf } from "./customs";
import { strataDataDir } from "./download";
import { configPaths, roomOf } from "./files";
import { chatsAtWork, installedModels, serving } from "./serving";
import { cache, live, stopServed, type Send } from "./state";

// Taking a model away entirely: its run config and the settings beside it, and the files only it names (its config
// says which; a file another installed model's config also names stays). Strata's own `models remove` only un-lists
// a custom build and never touches files, so the rest is done here.
export async function removeModel(body: any, send: Send) {
  const id = String(body?.id || "");
  // A build got from Hugging Face: Strata un-lists it, and its file goes (it's Archmarshal's own download).
  const custom = customOf(id);
  if (custom) {
    if (live.job?.phase === "running" || live.job?.phase === "paused")
      return send(409, {
        error: "Strata is getting or starting a model. Wait for it, or cancel it, then take this one away.",
      });
    if ((await serving()).some((n: string) => sameName(n, custom.label))) {
      if (chatsAtWork())
        return send(409, {
          error: `${custom.label} is the model answering one of your chats right now. Wait for the chat, or stop it, then take the model away.`,
        });
      await stopServed();
    }
    await strata(["models", "remove", custom.label], 30_000).catch(() => null);
    let bytes = 0;
    for (const f of [custom.path, `${custom.path}.part`]) {
      try {
        if (fs.existsSync(f)) {
          bytes += fs.statSync(f).size;
          fs.rmSync(f, { force: true });
        }
      } catch {
        /* already gone */
      }
    }
    saveCustoms(customs().filter((c) => c.label !== custom.label));
    cache.installed = null;
    return send(200, { ok: true, gone: 1, bytes });
  }
  const known = (await installedModels()).find((m) => sameName(m.id, id));
  if (!known) return send(404, { error: "That model isn't installed in Strata." });
  if (live.job?.phase === "running" || live.job?.phase === "paused")
    return send(409, {
      error: "Strata is getting or starting a model. Wait for it, or cancel it, then take this one away.",
    });
  const data = await strataDataDir();
  if (!data || !known.dir)
    return send(409, {
      error:
        "Strata's folders couldn't be worked out, so its files can't be told apart from other models'. Nothing was removed.",
    });
  // What it serves now is stopped first: its files are open while it runs.
  if ((await serving()).some((n: string) => sameName(n, known.id))) {
    if (chatsAtWork())
      return send(409, {
        error: `${known.id} is the model answering one of your chats right now. Wait for the chat, or stop it, then take the model away.`,
      });
    const r = await stopServed();
    if (r.code !== 0)
      return send(500, {
        error: (r.err || r.out).trim().slice(-300) || "Strata couldn't stop the model, so it wasn't taken away.",
      });
  }
  const cfgFile = path.join(known.dir, `strata-${known.id}.json`);
  let cfg: any = null;
  try {
    cfg = JSON.parse(fs.readFileSync(cfgFile, "utf8"));
  } catch {
    /* unreadable: its files are found by its size's name alone */
  }
  // The files other installed models name stay: a config can point at a file another model uses too. (Windows file
  // names are told apart not by their letters: compared without them.)
  const key = (f: string) => path.normalize(f).toLowerCase(),
    kept = new Set<string>();
  for (const m of await installedModels()) {
    if (sameName(m.id, known.id)) continue;
    try {
      for (const f of configPaths(JSON.parse(fs.readFileSync(path.join(m.dir, `strata-${m.id}.json`), "utf8")), data))
        kept.add(key(f));
    } catch {
      /* can't be read: nothing of it is kept */
    }
  }
  const spec = await specOf(known.id),
    size = spec.model.toLowerCase();
  const doomed = (cfg ? configPaths(cfg, data) : []).filter((f) => !kept.has(key(f)));
  // Files of its size no config names (a download Strata laid out anew, say) go too: they are its own.
  try {
    const familyDir = path.join(data, "models", spec.family);
    for (const n of fs.readdirSync(familyDir)) {
      const f = path.join(familyDir, n);
      if (n.toLowerCase().includes(size) && !kept.has(key(f)) && !doomed.some((d) => key(d) === key(f))) doomed.push(f);
    }
  } catch {
    /* no such folder: nothing more to take */
  }
  let bytes = 0,
    gone = 0;
  // A file's marks beside it (that its download finished, that it was prepared) go with it.
  const take = (f: string) => {
    for (const target of [f, `${f}.done`, `${f}.prepared.json`, `${f}.part.chunks`]) {
      try {
        if (!fs.existsSync(target)) continue;
        bytes += roomOf(target);
        fs.rmSync(target, { recursive: true, force: true });
        gone++;
      } catch {
        /* already gone */
      }
    }
  };
  for (const f of doomed) take(f);
  // Its own settings beside it, the run config last: a removal that stopped short leaves it listed, and can be done again.
  for (const name of [
    `strata-${known.id}.json.bak`,
    `strata-${known.id}.log`,
    `strata-${known.id}.bat`,
    `strata-${known.id}.cmd`,
    `run-${known.id}.bat`,
    `strata-${known.id}.json`,
  ]) {
    try {
      const f = path.join(known.dir, name);
      if (fs.existsSync(f)) {
        bytes += roomOf(f);
        fs.rmSync(f);
        gone++;
      }
    } catch {
      /* already gone */
    }
  }
  cache.installed = null;
  cache.catalog = null;
  // The setting that starts it when Archmarshal starts, if it names this model: it can no longer be started.
  const [lastFamily, lastModel] = readSettings().ai.strataModel.split("/");
  if (lastFamily && lastModel && sameName(lastFamily, spec.family) && sameName(lastModel, spec.model))
    writeSettings({ ai: { strataModel: "" } });
  return send(200, { ok: true, gone, bytes });
}
