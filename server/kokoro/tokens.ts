// Words into Kokoro's tokens, here in the server's own thread (a dictionary lookup, a millisecond a sentence), and the
// voices' styles; the dictionaries, network and styles are loaded once and kept until let go.
import fs from "node:fs";
import path from "node:path";
import { lexicon, loadGuess, phonemize, type Guess, type Lexicon } from "../phonemes";
import { KOKORO_DIR } from "./files";

const said: Partial<Record<"gb" | "us", { lex: Lexicon; guess: Guess }>> = {};
let vocab: Record<string, number> | null = null;
const styles = new Map<string, Float32Array>();
function phonemesOf(accent: "gb" | "us") {
  return (said[accent] ||= {
    lex: lexicon(readJson(`misaki/${accent}_gold.json`), readJson(`misaki/${accent}_silver.json`), accent === "gb"),
    guess: loadGuess(
      fs.readFileSync(path.join(KOKORO_DIR, `guess/${accent}.safetensors`)),
      readJson(`guess/${accent}.json`),
    ),
  });
}
const readJson = (f: string) => JSON.parse(fs.readFileSync(path.join(KOKORO_DIR, f), "utf8"));

/** A voice's style for a text of `n` phonemes (each voice has one for every length, up to 510). */
export function styleOf(voice: string, n: number): Float32Array {
  let pack = styles.get(voice);
  if (!pack) {
    const b = fs.readFileSync(path.join(KOKORO_DIR, `voices/${voice}.bin`));
    pack = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    styles.set(voice, pack);
  }
  const at = Math.max(0, Math.min(n, pack.length / 256) - 1);
  return pack.slice(at * 256, at * 256 + 256);
}

/** Text that's sayable already (no digits) as Kokoro's tokens, in the voice's accent: at most 510 of them. */
export function kokoroTokens(text: string, voice: string): { ps: string; ids: number[] } {
  vocab ||= readJson("tokenizer.json").model.vocab as Record<string, number>;
  const p = phonemesOf(voice[0] === "b" ? "gb" : "us");
  const ps = phonemize(text, p.lex, p.guess);
  return {
    ps,
    ids: [...ps]
      .map((c) => vocab![c])
      .filter((x) => x !== undefined)
      .slice(0, 510),
  };
}

/** The dictionaries, vocabulary and styles let go (with the thread, letGoKokoro). */
export function forgetWords() {
  delete said.gb;
  delete said.us;
  vocab = null;
  styles.clear();
}
