// The fallback network run by hand: a one-layer BART, letters in, phonemes out, one at a time.

export interface Net {
  d: number;
  ffn: number;
  w: Map<string, Float32Array>;
  letters: string;
  sounds: string;
  maxPos: number;
}

export function run(net: Net, word: string): string | null {
  const { d, w } = net,
    W = (k: string) => {
      const x = w.get(k);
      if (!x) throw new Error(`${k} is missing`);
      return x;
    };
  const ids = [
    1,
    ...[...word].map((c) => {
      const i = net.letters.indexOf(c);
      return i >= 4 ? i : 3;
    }),
    2,
  ].slice(0, net.maxPos);
  const linear = (x: Float32Array, rows: number, inn: number, outn: number, name: string) => {
    const wt = W(`${name}.weight`),
      b = W(`${name}.bias`),
      y = new Float32Array(rows * outn);
    for (let r = 0; r < rows; r++)
      for (let o = 0; o < outn; o++) {
        let s = b[o];
        const wo = o * inn,
          xr = r * inn;
        for (let i = 0; i < inn; i++) s += wt[wo + i] * x[xr + i];
        y[r * outn + o] = s;
      }
    return y;
  };
  const norm = (x: Float32Array, rows: number, name: string) => {
    const g = W(`${name}.weight`),
      b = W(`${name}.bias`);
    for (let r = 0; r < rows; r++) {
      let m = 0,
        v = 0;
      for (let i = 0; i < d; i++) m += x[r * d + i];
      m /= d;
      for (let i = 0; i < d; i++) {
        const t = x[r * d + i] - m;
        v += t * t;
      }
      const s = 1 / Math.sqrt(v / d + 1e-5);
      for (let i = 0; i < d; i++) x[r * d + i] = (x[r * d + i] - m) * s * g[i] + b[i];
    }
    return x;
  };
  const add = (a: Float32Array, b: Float32Array) => {
    for (let i = 0; i < a.length; i++) a[i] += b[i];
    return a;
  };
  const attend = (x: Float32Array, rows: number, kv: Float32Array, kvRows: number, name: string, causal: boolean) => {
    const q = linear(x, rows, d, d, `${name}.q_proj`),
      k = linear(kv, kvRows, d, d, `${name}.k_proj`),
      v = linear(kv, kvRows, d, d, `${name}.v_proj`);
    const out = new Float32Array(rows * d),
      scale = 1 / Math.sqrt(d);
    for (let r = 0; r < rows; r++) {
      const upto = causal ? r + 1 : kvRows,
        s = new Float32Array(upto);
      let most = -Infinity;
      for (let c = 0; c < upto; c++) {
        let t = 0;
        for (let i = 0; i < d; i++) t += q[r * d + i] * scale * k[c * d + i];
        s[c] = t;
        if (t > most) most = t;
      }
      let sum = 0;
      for (let c = 0; c < upto; c++) {
        s[c] = Math.exp(s[c] - most);
        sum += s[c];
      }
      for (let c = 0; c < upto; c++) {
        const p = s[c] / sum;
        for (let i = 0; i < d; i++) out[r * d + i] += p * v[c * d + i];
      }
    }
    return linear(out, rows, d, d, `${name}.out_proj`);
  };
  const gelu = (x: Float32Array) => {
    for (let i = 0; i < x.length; i++) x[i] = 0.5 * x[i] * (1 + erf(x[i] / Math.SQRT2));
    return x;
  };
  const ffn = (x: Float32Array, rows: number, name: string) =>
    linear(gelu(linear(x, rows, d, net.ffn, `${name}.fc1`)), rows, net.ffn, d, `${name}.fc2`);
  const embed = (toks: number[], side: string) => {
    const e = W("model.shared.weight"),
      p = W(`model.${side}.embed_positions.weight`),
      x = new Float32Array(toks.length * d);
    toks.forEach((t, r) => {
      for (let i = 0; i < d; i++) x[r * d + i] = e[t * d + i] + p[(r + 2) * d + i];
    });
    return norm(x, toks.length, `model.${side}.layernorm_embedding`);
  };
  // The letters, read once.
  const L = ids.length;
  let enc = embed(ids, "encoder");
  enc = norm(
    add(enc, attend(enc, L, enc, L, "model.encoder.layers.0.self_attn", false)),
    L,
    "model.encoder.layers.0.self_attn_layer_norm",
  );
  enc = norm(add(enc, ffn(enc, L, "model.encoder.layers.0")), L, "model.encoder.layers.0.final_layer_norm");
  // The sounds, one after the other, each the likeliest.
  const out = [1],
    shared = W("model.shared.weight"),
    bias = W("final_logits_bias"),
    V = bias.length;
  while (out.length < net.maxPos) {
    const T = out.length;
    let x = embed(out, "decoder");
    x = norm(
      add(x, attend(x, T, x, T, "model.decoder.layers.0.self_attn", true)),
      T,
      "model.decoder.layers.0.self_attn_layer_norm",
    );
    x = norm(
      add(x, attend(x, T, enc, L, "model.decoder.layers.0.encoder_attn", false)),
      T,
      "model.decoder.layers.0.encoder_attn_layer_norm",
    );
    x = norm(add(x, ffn(x, T, "model.decoder.layers.0")), T, "model.decoder.layers.0.final_layer_norm");
    let best = 0,
      most = -Infinity;
    for (let t = 0; t < V; t++) {
      let s = bias[t];
      for (let i = 0; i < d; i++) s += shared[t * d + i] * x[(T - 1) * d + i];
      if (s > most) {
        most = s;
        best = t;
      }
    }
    if (best === 2) break;
    out.push(best);
  }
  return (
    out
      .slice(1)
      .filter((t) => t > 3)
      .map((t) => net.sounds[t] || "")
      .join("") || null
  );
}

/** The error function (Abramowitz and Stegun 7.1.26, close to a ten-millionth): GELU's curve. */
function erf(x: number): number {
  const s = x < 0 ? -1 : 1,
    a = Math.abs(x),
    t = 1 / (1 + 0.3275911 * a);
  return (
    s *
    (1 -
      ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
        t *
        Math.exp(-a * a))
  );
}
