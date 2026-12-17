// The guess for a word no dictionary has: Misaki's fallback network, loaded from its files, with its answers kept.
import { run, type Net } from "./net";
import type { Guess } from "./rules";

// ---- The guess: Misaki's fallback network, run by hand ---------------------------------------------------------------
//
// A BART with one layer each side, one attention head, 128 wide: letters in, phonemes out, one at a time. Small enough
// that plain loops take a millisecond or two a word, so it needs no engine.

/** The network from its files: model.safetensors and config.json (its letters and sounds). */
export function loadGuess(
  safetensors: Buffer,
  config: {
    d_model: number;
    encoder_ffn_dim: number;
    grapheme_chars: string;
    phoneme_chars: string;
    max_position_embeddings: number;
  },
): Guess {
  const n = Number(safetensors.readBigUInt64LE(0)),
    head = JSON.parse(safetensors.subarray(8, 8 + n).toString("utf8"));
  const w = new Map<string, Float32Array>();
  for (const [k, v] of Object.entries<any>(head)) {
    if (k === "__metadata__" || v.dtype !== "F32") continue;
    const [a, b] = v.data_offsets as [number, number],
      bytes = safetensors.subarray(8 + n + a, 8 + n + b);
    w.set(k, new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)));
  }
  const net: Net = {
    d: config.d_model,
    ffn: config.encoder_ffn_dim,
    w,
    letters: config.grapheme_chars,
    sounds: config.phoneme_chars,
    maxPos: config.max_position_embeddings,
  };
  const cache = new Map<string, string | null>();
  return (word) => {
    if (cache.has(word)) return cache.get(word)!;
    let r: string | null = null;
    try {
      r = run(net, word);
    } catch {
      r = null;
    }
    if (cache.size > 2000) cache.clear();
    cache.set(word, r);
    return r;
  };
}
