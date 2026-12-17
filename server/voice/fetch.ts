// Getting the engine and a model's files: a response written to a file, an archive unpacked, a model fetched.
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { VERSION } from "../desktop";
import {
  type VoiceEngine,
  VOICE,
  ENGINE_DIR,
  ENGINE_ID,
  ENGINE_SIZE,
  WIN,
  engineUrl,
  readJson,
  engineUsers,
  MODELS,
  sizeOf,
} from "./files";
import { letGo } from "./model";

/** A download: for which model, whether it's at the engine or the model's files, how far, and how it ended. */
export interface Download {
  model: VoiceEngine;
  stage: "engine" | "model";
  received: number;
  total: number;
  error?: string;
  stop?: AbortController;
}

/** Writes a response's body to a file, counting what came. */
export async function save(res: Response, file: string, count: (n: number) => void) {
  const out = fs.createWriteStream(file);
  try {
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      if (!out.write(chunk)) await new Promise((r) => out.once("drain", r));
      count(chunk.length);
    }
  } finally {
    await new Promise((r) => out.end(r));
  }
}

/** The engine: its archive, unpacked beside where it goes, then put in place of the one there was. */
export async function fetchEngine(d: { stage: string; received: number; total: number }, signal: AbortSignal) {
  Object.assign(d, { stage: "engine", received: 0, total: ENGINE_SIZE });
  const res = await fetch(engineUrl(), { redirect: "follow", signal });
  if (!res.ok || !res.body)
    throw new Error(
      res.status === 404
        ? `This version's voice engine isn't on GitHub (${VERSION}).`
        : `GitHub answered HTTP ${res.status} for the voice engine.`,
    );
  d.total = Number(res.headers.get("content-length")) || ENGINE_SIZE;
  const archive = path.join(VOICE, `engine-download.${WIN ? "zip" : "tar.gz"}`),
    fresh = path.join(VOICE, "engine-new");
  fs.mkdirSync(VOICE, { recursive: true });
  fs.rmSync(fresh, { recursive: true, force: true });
  try {
    await save(res, archive, (n) => {
      d.received += n;
    });
    if (d.total && fs.statSync(archive).size !== d.total)
      throw new Error("The voice engine came incomplete. Try again.");
    fs.mkdirSync(fresh);
    await new Promise<void>((resolve, reject) => {
      // (Windows' own tar reads zips.)
      const tar = WIN ? path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe") : "tar";
      execFile(tar, [WIN ? "-xf" : "-xzf", archive, "-C", fresh], { windowsHide: true, timeout: 5 * 60e3 }, (e) =>
        e ? reject(new Error(`The voice engine couldn't be unpacked: ${e.message}`)) : resolve(),
      );
    });
    const unpacked = path.join(fresh, "voice");
    if (readJson(path.join(unpacked, "engine.json"))?.id !== ENGINE_ID)
      throw new Error("The voice engine that came isn't the one this version needs.");
    letGo();
    for (const u of engineUsers) u.letGo();
    fs.rmSync(ENGINE_DIR, { recursive: true, force: true });
    fs.renameSync(unpacked, ENGINE_DIR);
  } finally {
    fs.rmSync(archive, { force: true });
    fs.rmSync(fresh, { recursive: true, force: true });
  }
}

/** A model's files, one after the other (those already whole are kept). */
export async function fetchModel(m: VoiceEngine, d: Download, signal: AbortSignal) {
  const { dir, url, files } = MODELS[m];
  Object.assign(d, { stage: "model", received: 0, total: sizeOf(m) });
  for (const [f, size] of files) {
    const file = path.join(dir, f);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (fs.existsSync(file) && fs.statSync(file).size === size) {
      d.received += size;
      continue;
    }
    const res = await fetch(url + f, { redirect: "follow", signal });
    if (!res.ok || !res.body) throw new Error(`huggingface.co answered HTTP ${res.status} for ${f}.`);
    const part = `${file}.part`;
    await save(res, part, (n) => {
      d.received += n;
    });
    if (fs.statSync(part).size !== size) throw new Error(`${f} came incomplete. Try again.`);
    fs.renameSync(part, file);
  }
}
