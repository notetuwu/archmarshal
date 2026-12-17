// Reading aloud's words and requests: the engines and voices there are, how fast they read, the sample a voice says,
// how a voice is named, and the call to the server's /api/voice.
import type { TFunction } from "i18next";
import type { SpeechState } from "../../../voice/speak";
import { formatNumber } from "../../../i18n/format";

/** A size in bytes, as megabytes. */
export const mb = (n: number) => formatNumber(Math.round(n / 1e6), { style: "unit", unit: "megabyte" });
export const call = async (method: string, path: string, body?: unknown): Promise<SpeechState> => {
  const r = await fetch(`/api/voice${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
};
export interface Voice {
  id: string;
  name: string;
  engine: "supertonic" | "kokoro";
  languages: string[];
  accent?: string;
  gender: string;
  installed: boolean;
}
export type Engine = Voice["engine"];
export const ENGINES: { id: Engine; name: string; about: string }[] = [
  { id: "kokoro", name: "Kokoro", about: "speechSettings.kokoroAbout" },
  { id: "supertonic", name: "Supertonic", about: "speechSettings.supertonicAbout" },
];
export const RATES: [number, string][] = [
  [0.85, "speechSettings.rates.slower"],
  [1, "speechSettings.rates.normal"],
  [1.2, "speechSettings.rates.faster"],
  [1.4, "speechSettings.rates.fast"],
];
/** What "Play sample" says, in the language the voice is picked for (not the page's: it's the voice's own language). */
export const SAMPLE = {
  en: "Good evening. This is how I sound reading an answer.",
  de: "Guten Abend. So klinge ich, wenn ich eine Antwort vorlese.",
};
/** A voice's label, by its accent and gender (keys written out, so each language words it its own way). */
export const LABELS: Record<string, string> = {
  "British female": "speechSettings.voiceLabel.britishFemale",
  "British male": "speechSettings.voiceLabel.britishMale",
  "American female": "speechSettings.voiceLabel.americanFemale",
  "American male": "speechSettings.voiceLabel.americanMale",
};
/** A voice as the menu lists it: "George, British, male"; Supertonic's have only their number. */
export const label = (v: Voice, t: TFunction<"voice">) =>
  !v.accent
    ? v.name
    : LABELS[`${v.accent} ${v.gender}`]
      ? t(LABELS[`${v.accent} ${v.gender}`], { name: v.name })
      : `${v.name}, ${v.accent}, ${v.gender}`;
export const engineName = (e: Engine) => (e === "kokoro" ? "Kokoro" : "Supertonic");
