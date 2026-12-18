// The fallback network run by hand: a one-layer BART, letters in, phonemes out, one at a time. The sums are in f64
// and what's kept in f32, as JavaScript's numbers and Float32Arrays had them, so it guesses the same.
use crate::base::*;
use std::collections::HashMap;

pub struct Net {
    pub d: usize,
    pub ffn: usize,
    pub w: HashMap<String, Vec<f32>>,
    /// In UTF-16 units, as they're counted.
    pub letters: Vec<u16>,
    pub sounds: Vec<u16>,
    pub max_pos: usize,
}
type X = Vec<f32>;

impl Net {
    fn w(&self, k: &str) -> Res<&[f32]> {
        self.w.get(k).map(Vec::as_slice).ok_or_else(|| fail!("{k} is missing"))
    }
    fn linear(&self, x: &[f32], rows: usize, inn: usize, outn: usize, name: &str) -> Res<X> {
        let (wt, b) = (self.w(&format!("{name}.weight"))?, self.w(&format!("{name}.bias"))?);
        let mut y = vec![0f32; rows * outn];
        for r in 0..rows {
            for o in 0..outn {
                let mut s = b[o] as f64;
                let (wo, xr) = (o * inn, r * inn);
                for i in 0..inn {
                    s += wt[wo + i] as f64 * x[xr + i] as f64;
                }
                y[r * outn + o] = s as f32;
            }
        }
        Ok(y)
    }
    fn norm(&self, mut x: X, rows: usize, name: &str) -> Res<X> {
        let (g, b, d) = (self.w(&format!("{name}.weight"))?, self.w(&format!("{name}.bias"))?, self.d);
        for r in 0..rows {
            let row = &mut x[r * d..(r + 1) * d];
            let m = row.iter().map(|v| *v as f64).sum::<f64>() / d as f64;
            let v: f64 = row.iter().map(|v| (*v as f64 - m) * (*v as f64 - m)).sum();
            let s = 1.0 / (v / d as f64 + 1e-5).sqrt();
            for i in 0..d {
                row[i] = ((row[i] as f64 - m) * s * g[i] as f64 + b[i] as f64) as f32;
            }
        }
        Ok(x)
    }
    fn attend(&self, x: &[f32], rows: usize, kv: &[f32], kv_rows: usize, name: &str, causal: bool) -> Res<X> {
        let d = self.d;
        let q = self.linear(x, rows, d, d, &format!("{name}.q_proj"))?;
        let k = self.linear(kv, kv_rows, d, d, &format!("{name}.k_proj"))?;
        let v = self.linear(kv, kv_rows, d, d, &format!("{name}.v_proj"))?;
        let mut out = vec![0f32; rows * d];
        let scale = 1.0 / (d as f64).sqrt();
        for r in 0..rows {
            let upto = if causal { r + 1 } else { kv_rows };
            let mut s = vec![0f32; upto];
            let mut most = f64::NEG_INFINITY;
            for c in 0..upto {
                let mut t = 0f64;
                for i in 0..d {
                    t += q[r * d + i] as f64 * scale * k[c * d + i] as f64;
                }
                s[c] = t as f32;
                if t > most {
                    most = t;
                }
            }
            let mut sum = 0f64;
            for c in 0..upto {
                s[c] = (s[c] as f64 - most).exp() as f32;
                sum += s[c] as f64;
            }
            for c in 0..upto {
                let p = s[c] as f64 / sum;
                for i in 0..d {
                    out[r * d + i] = (out[r * d + i] as f64 + p * v[c * d + i] as f64) as f32;
                }
            }
        }
        self.linear(&out, rows, d, d, &format!("{name}.out_proj"))
    }
    fn ffn(&self, x: &[f32], rows: usize, name: &str) -> Res<X> {
        let mut h = self.linear(x, rows, self.d, self.ffn, &format!("{name}.fc1"))?;
        for v in h.iter_mut() {
            let x = *v as f64;
            *v = (0.5 * x * (1.0 + erf(x / std::f64::consts::SQRT_2))) as f32;
        }
        self.linear(&h, rows, self.ffn, self.d, &format!("{name}.fc2"))
    }
    fn embed(&self, toks: &[usize], side: &str) -> Res<X> {
        let (e, p, d) =
            (self.w("model.shared.weight")?, self.w(&format!("model.{side}.embed_positions.weight"))?, self.d);
        let mut x = vec![0f32; toks.len() * d];
        for (r, t) in toks.iter().enumerate() {
            for i in 0..d {
                x[r * d + i] = (e[t * d + i] as f64 + p[(r + 2) * d + i] as f64) as f32;
            }
        }
        self.norm(x, toks.len(), &format!("model.{side}.layernorm_embedding"))
    }
    /// One layer: attention (to itself or to the letters read), then the feed-forward, each added and normed.
    fn block(&self, x: X, rows: usize, att: X, name: &str) -> Res<X> {
        self.norm(add(x, &att), rows, name)
    }
}
fn add(mut a: X, b: &[f32]) -> X {
    for (x, y) in a.iter_mut().zip(b) {
        *x = (*x as f64 + *y as f64) as f32;
    }
    a
}

pub fn run(net: &Net, word: &str) -> Res<Option<String>> {
    let mut ids = vec![1usize];
    for c in word.chars() {
        let mut buf = [0u16; 2];
        let unit = c.encode_utf16(&mut buf);
        let i = net.letters.windows(unit.len()).position(|w| w == unit);
        ids.push(i.filter(|i| *i >= 4).unwrap_or(3));
    }
    ids.push(2);
    ids.truncate(net.max_pos);
    // The letters, read once.
    let l = ids.len();
    let enc = net.embed(&ids, "encoder")?;
    let att = net.attend(&enc, l, &enc, l, "model.encoder.layers.0.self_attn", false)?;
    let enc = net.block(enc, l, att, "model.encoder.layers.0.self_attn_layer_norm")?;
    let f = net.ffn(&enc, l, "model.encoder.layers.0")?;
    let enc = net.block(enc, l, f, "model.encoder.layers.0.final_layer_norm")?;
    // The sounds, one after the other, each the likeliest.
    let mut out = vec![1usize];
    let (shared, bias, d) = (net.w("model.shared.weight")?, net.w("final_logits_bias")?, net.d);
    while out.len() < net.max_pos {
        let t = out.len();
        let x = net.embed(&out, "decoder")?;
        let att = net.attend(&x, t, &x, t, "model.decoder.layers.0.self_attn", true)?;
        let x = net.block(x, t, att, "model.decoder.layers.0.self_attn_layer_norm")?;
        let att = net.attend(&x, t, &enc, l, "model.decoder.layers.0.encoder_attn", false)?;
        let x = net.block(x, t, att, "model.decoder.layers.0.encoder_attn_layer_norm")?;
        let f = net.ffn(&x, t, "model.decoder.layers.0")?;
        let x = net.block(x, t, f, "model.decoder.layers.0.final_layer_norm")?;
        let (mut best, mut most) = (0, f64::NEG_INFINITY);
        for v in 0..bias.len() {
            let mut s = bias[v] as f64;
            for i in 0..d {
                s += shared[v * d + i] as f64 * x[(t - 1) * d + i] as f64;
            }
            if s > most {
                most = s;
                best = v;
            }
        }
        if best == 2 {
            break;
        }
        out.push(best);
    }
    let said: String = out[1..]
        .iter()
        .filter(|t| **t > 3)
        .filter_map(|t| net.sounds.get(*t))
        .map(|u| String::from_utf16_lossy(&[*u]))
        .collect();
    Ok(Some(said).filter(|s| !s.is_empty()))
}

/// The error function (Abramowitz and Stegun 7.1.26, close to a ten-millionth): GELU's curve.
fn erf(x: f64) -> f64 {
    let s = if x < 0.0 { -1.0 } else { 1.0 };
    let a = x.abs();
    let t = 1.0 / (1.0 + 0.3275911 * a);
    s * (1.0
        - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592)
            * t
            * (-a * a).exp())
}
