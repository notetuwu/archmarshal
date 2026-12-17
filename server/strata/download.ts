// How far a download really is: Strata's data folder, the file being got now (from its list of finished pieces),
// and the job watched every two seconds while it runs.
import fs from "node:fs";
import path from "node:path";
import { proxyRate } from "../strata-net";
import { catalog } from "./catalog";
import { jsonOf, strata } from "./cli";
import { cache, live, type Job } from "./state";

// ---- How far a download really is ---------------------------------------------------------------------------------------

/** Strata's own data folder (Strata-data: the models and the packs), as it says itself; asked once. */
export async function strataDataDir(): Promise<string> {
  if (cache.dataDir === null) {
    const d = jsonOf(
      (await strata(["models", "explain", "Compact", "--family", "qwen4-35b-a3b", "--output", "json"])).out,
    );
    cache.dataDir = typeof d?.data_dir === "string" && d.data_dir ? d.data_dir : "";
  }
  return cache.dataDir || "";
}
/** Where Strata keeps its model files. */
export async function strataModelsDir(): Promise<string> {
  const d = await strataDataDir();
  return d ? path.join(d, "models") : "";
}
/** The file being downloaded now, and how much of it is here. Strata prints its progress only every tenth, and a
 *  download in pieces reserves the file's room ahead, so neither its lines nor the file's size say this: the list
 *  of finished pieces beside the file does (<name>.part.chunks: { total, chunk, done: [[from, to), …] }). */
export function downloadNow(
  dir: string,
  since: number,
): {
  file: string;
  done: number;
  total: number;
  /** Bytes of the model's files got before this one, and which file this is (1, 2…). */ before: number;
  nth: number;
} | null {
  let newest: { file: string; done: number; total: number; at: number; folder: string } | null = null;
  const look = (folder: string, depth: number) => {
    let names: fs.Dirent[] = [];
    try {
      names = fs.readdirSync(folder, { withFileTypes: true });
    } catch {
      return;
    }
    for (const n of names) {
      const full = path.join(folder, n.name);
      if (n.isDirectory()) {
        if (depth < 3) look(full, depth + 1);
        continue;
      }
      if (!n.name.endsWith(".part.chunks")) continue;
      try {
        const d = JSON.parse(fs.readFileSync(full, "utf8")),
          at = fs.statSync(full).mtimeMs,
          total = Number(d.total),
          chunk = Number(d.chunk);
        if (!(total > 0) || !(chunk > 0) || !Array.isArray(d.done)) continue;
        const done = Math.min(
          total,
          d.done.reduce((sum: number, r: any) => sum + (Number(r?.[1]) - Number(r?.[0]) || 0) * chunk, 0),
        );
        if (!newest || at > newest.at)
          newest = { file: n.name.slice(0, -".part.chunks".length), done, total, at, folder };
      } catch {
        /* being written this moment: read next time */
      }
    }
  };
  if (dir) look(dir, 0);
  const now = newest as { file: string; done: number; total: number; at: number; folder: string } | null;
  // (One not touched for two minutes is a download that was given up, not this one; nor is one last touched before this
  // start: a model that was only being loaded was said to be downloading what a cancelled one had left, 2026-12-14.)
  if (!now || Date.now() - now.at > 120_000 || now.at < since) return null;
  // A model in several files ("…-00002-of-00003.gguf") gets them one after the other: the earlier parts of this same
  // model that are whole beside it are what came before. Only those: the folder also holds other models of the family
  // (Balanced beside UD-IQ4_XS), which aren't part of this download.
  let before = 0,
    nth = 1;
  const part = /^(.*)-(\d+)-of-(\d+)(\.[^.]+)$/.exec(now.file);
  if (part) {
    nth = Number(part[2]);
    for (let i = 1; i < nth; i++) {
      const name = `${part[1]}-${String(i).padStart(part[2].length, "0")}-of-${part[3]}${part[4]}`;
      try {
        before += fs.statSync(path.join(now.folder, name)).size;
      } catch {
        /* not there (yet): left out */
      }
    }
  }
  return { file: now.file, done: now.done, total: now.total, before, nth };
}

/** Looks every two seconds at how far the job's download is, until the job ends. */
export function watchJob(mine: Job) {
  clearInterval(live.watch);
  const seen: [at: number, done: number][] = [];
  let forFile = "",
    whole = 0;
  const watch = (live.watch = setInterval(async () => {
    if (mine.phase !== "running") return clearInterval(watch);
    const now = downloadNow(await strataModelsDir(), mine.started);
    if (!now) {
      if (mine.file)
        Object.assign(mine, { file: "", done: 0, total: 0, rate: 0, pct: null, nth: 0, allDone: 0, allTotal: 0 });
      seen.length = 0;
      return;
    }
    if (now.file !== mine.file) seen.length = 0;
    seen.push([Date.now(), now.done]);
    // (Pieces finish in bursts, 16 at a time: the speed is taken over three minutes, so it doesn't read 0 between them.)
    while (seen.length > 2 && seen[0][0] < Date.now() - 180_000) seen.shift();
    const secs = (seen[seen.length - 1][0] - seen[0][0]) / 1000;
    // The whole download: what was here before this file, and what the catalog says is still missing as this file
    // starts (its figure is what is left to get, this file included, so it is asked afresh for each file).
    if (now.file !== forFile) {
      forFile = now.file;
      cache.catalog = null;
      const left =
        ((await catalog()).models.find(
          (m) => m.family === mine.family && m.model.toLowerCase() === mine.model.toLowerCase(),
        )?.sizeGb || 0) * 1e9;
      whole = left >= now.total * 0.99 ? now.before + left : 0;
    }
    // (Through the proxy its speed is counted as the bytes pass, second by second; else from the pieces finished.)
    const counted = mine.proxied ? proxyRate() : null;
    Object.assign(mine, {
      file: now.file,
      done: now.done,
      total: now.total,
      nth: now.nth,
      allDone: now.before + now.done,
      allTotal: whole,
      pct: (now.done / now.total) * 100,
      rate: counted?.active ? counted.rate : secs > 10 && now.done > seen[0][1] ? (now.done - seen[0][1]) / secs : 0,
    });
  }, 2000));
  watch.unref();
  return watch;
}
// (This file loaded again while a download runs: it is watched by this copy's code from here on.)
if (live.job?.phase === "running") watchJob(live.job);
