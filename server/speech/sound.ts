// Sound helpers for reading aloud: text cut into pieces the model takes well, silence trimmed, rates matched, WAV made.
import { SENTENCE_END } from "../../shared/sayable";

/** Pieces the model takes well: whole sentences, at most about 300 letters each. */
export function pieces(text: string): string[] {
  const out: string[] = [];
  let held = "";
  // (Each sentence alone, so each is said in its own language; as the page splits them, src/voice/speak/.)
  for (const s of text.split(SENTENCE_END)) {
    // (A short one, "Hello!", goes with the next: alone it's said with a long silence after it.)
    let rest = (held ? `${held} ${s}` : s).trim();
    held = "";
    if (rest.length < 24) {
      held = rest;
      continue;
    }
    while (rest.length > 300) {
      const cut = Math.max(rest.lastIndexOf(", ", 300), rest.lastIndexOf(" ", 300), 150);
      out.push(rest.slice(0, cut + 1).trim());
      rest = rest.slice(cut + 1).trim();
    }
    if (rest) out.push(rest);
  }
  if (held) out.push(held);
  return out;
}

/** Sound at a higher rate, each new sample between the two old ones around it. */
export function resample(pcm: Float32Array, from: number, to: number): Float32Array {
  const out = new Float32Array(Math.round((pcm.length * to) / from));
  for (let i = 0; i < out.length; i++) {
    const x = (i * from) / to,
      a = Math.floor(x),
      f = x - a;
    out[i] = (pcm[a] ?? 0) * (1 - f) + (pcm[a + 1] ?? pcm[a] ?? 0) * f;
  }
  return out;
}

/** The silence the model leaves before and after what it says, cut to a twentieth of a second. */
export function trim(pcm: Float32Array, rate: number): Float32Array {
  const W = Math.round(rate / 100),
    loud = (at: number) => {
      let e = 0;
      for (let i = at; i < Math.min(pcm.length, at + W); i++) e += pcm[i] * pcm[i];
      return Math.sqrt(e / W) > 0.006;
    };
  let from = 0,
    to = pcm.length;
  while (from < pcm.length && !loud(from)) from += W;
  while (to > from && !loud(Math.max(0, to - W))) to -= W;
  const keep = Math.round(rate * 0.05);
  return from >= to ? pcm.subarray(0, 0) : pcm.subarray(Math.max(0, from - keep), Math.min(pcm.length, to + keep));
}

/** 16-bit WAV, one channel. */
export function wav(pcm: Float32Array, rate: number): Buffer {
  const b = Buffer.alloc(44 + pcm.length * 2);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + pcm.length * 2, 4);
  b.write("WAVE", 8);
  b.write("fmt ", 12);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(pcm.length * 2, 40);
  for (let i = 0; i < pcm.length; i++)
    b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, pcm[i])) * 32767), 44 + i * 2);
  return b;
}
