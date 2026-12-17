// The server's recordings (api), and the voice activity model's numbers (vad.ts), fetched once for the page.
import { fromHalf, VAD_NUMBERS } from "../vad";
import { talkLog } from "./log";

export const api = (path: string, init?: RequestInit) => fetch(`/api/voice${path}`, init);

/** The voice activity model's numbers (vad.ts), fetched once for the page; null when they can't be had (the plain rule
 *  decides alone then). `vadFile.get` is what fetches them (a test gives them from a file). */
export const vadFile = {
  get: async (): Promise<ArrayBuffer> => {
    const r = await fetch("/voice/silero-vad-16k.f16");
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.arrayBuffer();
  },
};
let numbers: Promise<Float32Array | null> | null = null;
export const vadNumbers = () =>
  (numbers ||= vadFile
    .get()
    .then((b) => {
      const n = fromHalf(b);
      if (n.length !== VAD_NUMBERS) throw new Error("not the model");
      return n;
    })
    .catch((e) => {
      talkLog("vad", `The voice activity model couldn't be had (${(e as Error).message}): the plain rule decides.`);
      numbers = null;
      return null;
    }));
