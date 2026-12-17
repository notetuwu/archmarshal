// A voice activity model for conversation mode's microphone (listen.ts), in plain code: Silero VAD v5 (snakers4/
// silero-vad, MIT licence, public/voice/silero-vad-LICENSE.txt), its 16 kHz half, worked out here layer by layer
// instead of through an ONNX runtime, which the page doesn't have. Its numbers (310,000 of them, as 16-bit floats:
// 620 kB, taken from the published silero_vad.onnx) come with the app as public/voice/silero-vad-16k.f16 and are
// fetched when the microphone opens. What it says matches the published model's to within 0.002.
//
// Every 32 ms (512 samples, with the 64 before them) it says how likely that is someone speaking, 0..1: the sound's
// spectrum (a 256-point transform every 128 samples), four small convolutions, a memory (an LSTM of 128) that carries
// over from one piece to the next, and one weighted sum. About a millisecond and a half of work for each 32 ms.
// A fan, typing, a click, a knock, a door or a breath comes out low; a voice, also a quiet one in a loud room, high.
// (What that does for listening is measured in listen.ts.)

/** The model's numbers, in the order the file has them. */
const SIZES = {
  basis: 258 * 256,
  w0: 128 * 129 * 3,
  b0: 128,
  w1: 64 * 128 * 3,
  b1: 64,
  w2: 64 * 64 * 3,
  b2: 64,
  w3: 128 * 64 * 3,
  b3: 128,
  wih: 512 * 128,
  whh: 512 * 128,
  bih: 512,
  bhh: 512,
  wd: 128,
  bd: 1,
};
type Weights = Record<keyof typeof SIZES, Float32Array>;
export const VAD_NUMBERS = Object.values(SIZES).reduce((a, b) => a + b, 0);

/** 16-bit floats (little-endian) to 32-bit ones. */
export function fromHalf(bytes: ArrayBuffer): Float32Array {
  const h = new Uint16Array(bytes),
    out = new Float32Array(h.length);
  for (let i = 0; i < h.length; i++) {
    const v = h[i],
      s = v & 0x8000 ? -1 : 1,
      e = (v >> 10) & 0x1f,
      m = v & 0x3ff;
    out[i] = e === 0 ? s * m * 2 ** -24 : e === 31 ? (m ? NaN : s * Infinity) : s * (1 + m / 1024) * 2 ** (e - 15);
  }
  return out;
}

const relu = (x: number) => (x > 0 ? x : 0);
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

/** One convolution over time (kernel 3, one zero on each side), then ReLU: in [cin][len] → out [cout][outLen]. */
function conv(
  x: Float32Array,
  cin: number,
  len: number,
  w: Float32Array,
  b: Float32Array,
  cout: number,
  stride: number,
): [Float32Array, number] {
  const outLen = Math.floor((len - 1) / stride) + 1,
    y = new Float32Array(cout * outLen);
  for (let o = 0; o < cout; o++) {
    for (let t = 0; t < outLen; t++) {
      let s = b[o];
      const at = t * stride - 1;
      for (let c = 0; c < cin; c++) {
        const wo = (o * cin + c) * 3,
          xo = c * len;
        for (let k = 0; k < 3; k++) {
          const i = at + k;
          if (i >= 0 && i < len) s += w[wo + k] * x[xo + i];
        }
      }
      y[o * outLen + t] = relu(s);
    }
  }
  return [y, outLen];
}

export class Vad {
  private w: Weights;
  /** The LSTM's memory (h, c), and the 64 samples before the next piece. */
  private h = new Float32Array(128);
  private c = new Float32Array(128);
  private context = new Float32Array(64);
  private input = new Float32Array(640);
  private spec = new Float32Array(129 * 4);
  private gates = new Float32Array(512);

  constructor(numbers: Float32Array) {
    if (numbers.length !== VAD_NUMBERS)
      throw new Error(`The voice activity model has ${numbers.length} numbers, not ${VAD_NUMBERS}.`);
    const w = {} as Weights;
    let at = 0;
    for (const [k, n] of Object.entries(SIZES) as [keyof typeof SIZES, number][]) {
      w[k] = numbers.subarray(at, at + n);
      at += n;
    }
    this.w = w;
  }

  /** Forgets what it heard (a new microphone). */
  reset() {
    this.h.fill(0);
    this.c.fill(0);
    this.context.fill(0);
  }

  /** The next 512 samples (16 kHz, -1..1): how likely they're speech, 0..1. */
  step(x: Float32Array): number {
    const w = this.w,
      inp = this.input;
    // The 64 samples before, these 512, and 64 more mirrored at the end (reflect padding).
    inp.set(this.context, 0);
    inp.set(x.subarray(0, 512), 64);
    for (let i = 0; i < 64; i++) inp[576 + i] = inp[574 - i];
    this.context.set(x.subarray(448, 512));
    // Magnitude spectrum: 129 bins × 4 frames (the basis holds the real parts' 129 rows, then the imaginary ones').
    for (let t = 0; t < 4; t++) {
      const off = t * 128;
      for (let k = 0; k < 129; k++) {
        let re = 0,
          im = 0;
        const br = k * 256,
          bi = (k + 129) * 256;
        for (let i = 0; i < 256; i++) {
          const v = inp[off + i];
          re += w.basis[br + i] * v;
          im += w.basis[bi + i] * v;
        }
        this.spec[k * 4 + t] = Math.sqrt(re * re + im * im);
      }
    }
    let [y, len] = conv(this.spec, 129, 4, w.w0, w.b0, 128, 1);
    [y, len] = conv(y, 128, len, w.w1, w.b1, 64, 2);
    [y, len] = conv(y, 64, len, w.w2, w.b2, 64, 2);
    [y, len] = conv(y, 64, len, w.w3, w.b3, 128, 1);
    // (The first time step: there is one.) The LSTM: gates i, f, g, o.
    const g = this.gates,
      h = this.h,
      c = this.c;
    for (let r = 0; r < 512; r++) {
      let s = w.bih[r] + w.bhh[r];
      const ri = r * 128;
      for (let k = 0; k < 128; k++) s += w.wih[ri + k] * y[k * len] + w.whh[ri + k] * h[k];
      g[r] = s;
    }
    let out = w.bd[0];
    for (let k = 0; k < 128; k++) {
      c[k] = sigmoid(g[128 + k]) * c[k] + sigmoid(g[k]) * Math.tanh(g[256 + k]);
      h[k] = sigmoid(g[384 + k]) * Math.tanh(c[k]);
      out += w.wd[k] * relu(h[k]);
    }
    return sigmoid(out);
  }
}
