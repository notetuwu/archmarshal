// The download under way (one at a time), removing a model, and what Settings → Voice input shows.
import fs from "node:fs";
import { PACKAGED } from "../desktop";
import { type Download, fetchEngine, fetchModel } from "./fetch";
import {
  type VoiceEngine,
  ENGINES,
  ENGINE_DIR,
  ENGINE_SIZE,
  engineHere,
  engineUsers,
  MODELS,
  sizeOf,
  here,
  chosen,
  choose,
  engine,
} from "./files";
import { letGo, threadEngine } from "./model";
import { sessions } from "./session";

/** The download under way (one at a time): for which model, and whether it's at the engine or the model's files. */
let download: Download | null = null;

export const fetchingEngine = () =>
  (download?.stage === "engine" && !download.error) || engineUsers.some((u) => u.fetchingEngine());

/** Download: the engine when it isn't here (yet, or for this version), then the model; it's used from then on. */
async function fetchVoice(m: VoiceEngine) {
  const stop = new AbortController();
  const d: Download = { model: m, stage: "engine", received: 0, total: 0, stop };
  download = d;
  try {
    if (!engineHere()) await fetchEngine(d, stop.signal);
    if (!here(m)) await fetchModel(m, d, stop.signal);
    download = null;
    // (Chosen by downloading it: used from the next recording on.)
    choose(m);
    letGo();
  } catch (e) {
    const why = stop.signal.aborted
      ? ""
      : (e as Error).name === "TypeError"
        ? `${d.stage === "engine" ? "github.com" : "huggingface.co"} couldn't be reached. Are you online?`
        : (e as Error).message;
    if (download === d) download = why ? { ...d, stop: undefined, error: why } : null;
  }
}

/** Removes a model's files; with none left, the engine goes too (nothing of voice input stays). */
function remove(m: VoiceEngine) {
  if (download?.model === m) {
    download.stop?.abort();
    download = null;
  }
  if (engine() === m || !engine()) letGo();
  if (!sessions.size || threadEngine !== m) fs.rmSync(MODELS[m].dir, { recursive: true, force: true });
  engineUnused();
}
/** With nothing that runs on it downloaded any more (no model of voice input's, nor reading aloud's), the engine goes too. */
export function engineUnused() {
  if (PACKAGED && !ENGINES.some(here) && !sessions.size && !engineUsers.some((u) => u.here())) {
    letGo();
    fs.rmSync(ENGINE_DIR, { recursive: true, force: true });
  }
}

/** What Settings → Voice input shows. */
export const engines = () => ({
  engine: engine(),
  chosen: chosen(),
  available: !!engine(),
  voiceEngine: { installed: engineHere(), size: ENGINE_SIZE, bundled: !PACKAGED },
  whisper: { installed: here("whisper"), size: sizeOf("whisper") },
  parakeet: { installed: here("parakeet"), size: sizeOf("parakeet") },
  ultra: { installed: here("ultra"), size: sizeOf("ultra") },
  ...(download
    ? {
        download: {
          model: download.model,
          stage: download.stage,
          received: download.received,
          total: download.total,
          ...(download.error ? { error: download.error } : {}),
        },
      }
    : {}),
});

/** Starts downloading a model (unless it's under way already); false: another download is under way. */
export function startDownload(m: VoiceEngine): boolean {
  if ((download && !download.error && download.model !== m) || engineUsers.some((u) => u.fetchingEngine()))
    return false;
  if (!download || download.error) void fetchVoice(m);
  return true;
}
/** A download under way is stopped (what's done of it stays for next time); a finished model is removed. */
export function stopOrRemove(m: VoiceEngine) {
  if (download?.model === m && !download.error) {
    download.stop?.abort();
    download = null;
  } else {
    if (download?.model === m) download = null;
    remove(m);
  }
}
