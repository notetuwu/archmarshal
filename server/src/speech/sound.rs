// Sound helpers for reading aloud: text cut into pieces the model takes well, silence trimmed, rates matched, WAV made.
use crate::base::*;
use crate::shared::sayable::sentence_end;

/// s.lastIndexOf(what, from), in UTF-16 units (-1: none).
fn last_index(s: &[u16], what: &[u16], from: usize) -> isize {
    let top = from.min(s.len().saturating_sub(what.len()));
    (0..=top).rev().find(|i| s[*i..].starts_with(what)).map_or(-1, |i| i as isize)
}
fn text(u: &[u16]) -> String {
    String::from_utf16_lossy(u)
}

/// Pieces the model takes well: whole sentences, at most about 300 letters each.
pub fn pieces(t: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut held = String::new();
    // (Each sentence alone, so each is said in its own language; as the page splits them, src/voice/speak/.)
    let mut sentences = Vec::new();
    let mut at = 0;
    for m in sentence_end().find_iter(t) {
        sentences.push(&t[at..m.start()]);
        at = m.end();
    }
    sentences.push(&t[at..]);
    for s in sentences {
        // (A short one, "Hello!", goes with the next: alone it's said with a long silence after it.)
        let joined = if held.is_empty() { s.to_string() } else { format!("{held} {s}") };
        let mut rest: Vec<u16> = js::trim(&joined).encode_utf16().collect();
        held = String::new();
        if rest.len() < 24 {
            held = text(&rest);
            continue;
        }
        let (comma, space): (Vec<u16>, Vec<u16>) = (", ".encode_utf16().collect(), " ".encode_utf16().collect());
        while rest.len() > 300 {
            let cut = last_index(&rest, &comma, 300).max(last_index(&rest, &space, 300)).max(150) as usize;
            out.push(js::trim(&text(&rest[..(cut + 1).min(rest.len())])).to_string());
            rest = js::trim(&text(&rest[(cut + 1).min(rest.len())..])).encode_utf16().collect();
        }
        if !rest.is_empty() {
            out.push(text(&rest));
        }
    }
    if !held.is_empty() {
        out.push(held);
    }
    out
}

/// Sound at a higher rate, each new sample between the two old ones around it.
pub fn resample(pcm: &[f32], from: u32, to: u32) -> Vec<f32> {
    let n = (pcm.len() as f64 * to as f64 / from as f64).round() as usize;
    (0..n)
        .map(|i| {
            let x = i as f64 * from as f64 / to as f64;
            let a = x.floor() as usize;
            let f = x - a as f64;
            let p = |k: usize| pcm.get(k).map(|v| *v as f64);
            (p(a).unwrap_or(0.0) * (1.0 - f) + p(a + 1).or(p(a)).unwrap_or(0.0) * f) as f32
        })
        .collect()
}

/// The silence the model leaves before and after what it says, cut to a twentieth of a second.
pub fn trim(pcm: &[f32], rate: u32) -> &[f32] {
    let w = (rate as f64 / 100.0).round() as isize;
    let len = pcm.len() as isize;
    let loud = |at: isize| {
        let e: f64 = pcm[at as usize..(at + w).min(len) as usize].iter().map(|x| *x as f64 * *x as f64).sum();
        (e / w as f64).sqrt() > 0.006
    };
    let (mut from, mut to) = (0isize, len);
    while from < len && !loud(from) {
        from += w;
    }
    while to > from && !loud((to - w).max(0)) {
        to -= w;
    }
    let keep = (rate as f64 * 0.05).round() as isize;
    if from >= to { &pcm[..0] } else { &pcm[(from - keep).max(0) as usize..(to + keep).min(len) as usize] }
}

/// 16-bit WAV, one channel.
pub fn wav(pcm: &[f32], rate: u32) -> Vec<u8> {
    let n = pcm.len() as u32 * 2;
    let mut b = Vec::with_capacity(44 + n as usize);
    b.extend(b"RIFF");
    b.extend((36 + n).to_le_bytes());
    b.extend(b"WAVEfmt ");
    b.extend(16u32.to_le_bytes());
    b.extend(1u16.to_le_bytes());
    b.extend(1u16.to_le_bytes());
    b.extend(rate.to_le_bytes());
    b.extend((rate * 2).to_le_bytes());
    b.extend(2u16.to_le_bytes());
    b.extend(16u16.to_le_bytes());
    b.extend(b"data");
    b.extend(n.to_le_bytes());
    for x in pcm {
        // (Math.round: halves go up.)
        let v = ((*x as f64).clamp(-1.0, 1.0) * 32767.0 + 0.5).floor();
        b.extend((if v.is_nan() { 0 } else { v as i16 }).to_le_bytes());
    }
    b
}
