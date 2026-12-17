// The downloads of either engine (one at a time), removing one, and the state Settings shows.
import fs from "node:fs";
import path from "node:path";
import { fetchKokoro, isKokoroVoice, KOKORO_DEFAULT, KOKORO_SIZE, kokoroHere, removeKokoro } from "../kokoro";
import { engineHere, engineUnused, ENGINE_SIZE, fetchEngine, save } from "../voice";
import { prefs, voiceFor, writePrefs } from "./prefs";
import { letGo } from "./thread";
import { DIR, FILES, here, isVoice, ready, REPO_URL, SIZE } from "./voices";

export type Model = "supertonic" | "kokoro";
export let download: {
  model: Model;
  stage: "engine" | "model";
  received: number;
  total: number;
  error?: string;
  stop?: AbortController;
} | null = null;

export async function fetchSpeech(model: Model) {
  const stop = new AbortController();
  const d: NonNullable<typeof download> = { model, stage: "engine", received: 0, total: 0, stop };
  download = d;
  try {
    if (!engineHere()) await fetchEngine(d, stop.signal);
    if (model === "kokoro") {
      await fetchKokoro(d, stop.signal);
      download = null;
      // (Downloaded to be heard: English is read by its calm British voice from now on, unless the person picked
      // English's voice themselves; German keeps the voice it had.)
      const p = prefs();
      if (!isKokoroVoice(p.voice) && !p.picked)
        writePrefs({ ...p, voice: KOKORO_DEFAULT, voiceDe: p.voiceDe || (isVoice(p.voice) ? p.voice : undefined) });
      return;
    }
    Object.assign(d, { stage: "model", received: 0, total: SIZE });
    for (const [f, size] of FILES) {
      const file = path.join(DIR, f);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      if (fs.existsSync(file) && fs.statSync(file).size === size) {
        d.received += size;
        continue;
      }
      const res = await fetch(REPO_URL + f, { redirect: "follow", signal: stop.signal });
      if (!res.ok || !res.body) throw new Error(`huggingface.co answered HTTP ${res.status} for ${f}.`);
      const part = `${file}.part`;
      await save(res, part, (n) => {
        d.received += n;
      });
      if (fs.statSync(part).size !== size) throw new Error(`${f} came incomplete. Try again.`);
      fs.renameSync(part, file);
    }
    download = null;
  } catch (e) {
    const why = stop.signal.aborted
      ? ""
      : (e as Error).name === "TypeError"
        ? `${d.stage === "engine" ? "github.com" : model === "kokoro" ? "huggingface.co or github.com" : "huggingface.co"} couldn't be reached. Are you online?`
        : (e as Error).message;
    if (download === d) download = why ? { ...d, stop: undefined, error: why } : null;
  }
}

export function remove(model: Model) {
  if (download?.model === model) {
    if (!download.error) download.stop?.abort();
    download = null;
  }
  if (model === "kokoro") removeKokoro();
  else {
    letGo();
    fs.rmSync(DIR, { recursive: true, force: true });
  }
  engineUnused();
}

/** What Settings shows. installed and size: Supertonic's (as before there were two); voice and voiceDe: the voices
 *  that read English and German now. */
export const state = () => {
  const p = prefs();
  return {
    installed: here(),
    ready: ready(),
    size: SIZE,
    rate: p.rate,
    auto: p.auto,
    voice: voiceFor("en") || p.voice,
    voiceDe: voiceFor("de") || p.voiceDe || "F1",
    kokoro: { installed: kokoroHere(), size: KOKORO_SIZE },
    voiceEngine: { installed: engineHere(), size: ENGINE_SIZE },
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
  };
};

/** Stops a download of this engine under way (what's whole of it stays for next time); else removes the engine. */
export function stopOrRemove(model: Model) {
  if (download?.model === model && !download.error) {
    download.stop?.abort();
    download = null;
  } else remove(model);
}
