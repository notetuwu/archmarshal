// The names voice input should know, put right in its text afterwards (shared/voicetext.ts's correctNames).
// Parakeet can't be told which words to expect, so the names it'll meet here are put right afterwards where that's safe
// (shared/voicetext.ts, correctNames): Archmarshal's own, the apps', the projects', the models' (the words of their names),
// and the person's own list (Settings → Voice input, kept in data/voice/words.json).
import path from "node:path";
import { type KnownName } from "../../shared/voicetext";
import { VOICE, readJson } from "./files";

export const WORDS_FILE = path.join(VOICE, "words.json");
export const ownWords = (): string[] => {
  const w = readJson(WORDS_FILE)?.words;
  return Array.isArray(w)
    ? w.filter((x: unknown) => typeof x === "string" && x.trim()).map((x: string) => x.trim())
    : [];
};
const BUILT_IN: KnownName[] = [
  { word: "Archmarshal" },
  { word: "Strata" },
  { word: "Ollama" },
  { word: "Parakeet" },
  { word: "Supertonic" },
  { word: "Quartermaster" },
  { word: "GitHub" },
  { word: "Qwen", model: true },
];
/** Words in models' names that are plain words, not names. */
const PLAIN =
  /^(Default|Latest|Preview|Instruct|Chat|Mini|Nano|Flash|Lite|Pro|Plus|Max|Turbo|Model|Thinking|Reasoning|Coder|Code|Vision|Base|Large|Small|Medium|Recommended|Fast|Experimental|Free|Online|Local)$/;
/** The names gathered from the apps, the projects and the models (a minute old at most; gathered while it listens). */
let gathered: { at: number; names: KnownName[] } = { at: 0, names: [] },
  gathering = false;
export async function gather() {
  if (gathering || Date.now() - gathered.at < 60_000) return;
  gathering = true;
  try {
    const names: KnownName[] = [];
    const [{ liveApps }, { projectList }, { listModels }] = await Promise.all([
      import("../apps/registry"),
      import("../projects"),
      import("../ai"),
    ]);
    for (const a of await liveApps().catch(() => [])) names.push({ word: a.name });
    for (const p of (() => {
      try {
        return projectList();
      } catch {
        return [];
      }
    })())
      names.push({ word: p.name });
    // A model's name, by the words in it that are names ("Qwen3.6 27B" → Qwen; "Claude Opus 4.5" → Claude, Opus).
    const models = await Promise.race([
      listModels()
        .then((l) => l.models)
        .catch(() => []),
      new Promise<[]>((r) => setTimeout(() => r([]), 5000)),
    ]);
    for (const m of models)
      for (const w of m.name.match(/\p{Lu}[\p{L}]{2,}/gu) || [])
        if (!PLAIN.test(w)) names.push({ word: w, model: true });
    gathered = { at: Date.now(), names };
  } catch {
    /* the built-in ones and the person's own then */
  } finally {
    gathering = false;
  }
}
/** Every name it knows, each once (a name that is also a word of a model's is a model's). */
export function knownNames(): KnownName[] {
  const by = new Map<string, KnownName>();
  for (const n of [...BUILT_IN, ...ownWords().map((word): KnownName => ({ word })), ...gathered.names]) {
    const k = n.word.toLowerCase(),
      had = by.get(k);
    // (One word each: a name of several words, "Finance module", is heard right as its words are.)
    if (n.word.length >= 3 && n.word.length <= 40 && !/\s/.test(n.word))
      by.set(k, { word: had?.word || n.word, model: had?.model || n.model });
  }
  return [...by.values()];
}
