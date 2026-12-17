// Whisper's input: the sound (padded or cut to 30 s) as 80 log-mel bands every 10 ms, made as transformers.js makes
// them (WhisperFeatureExtractor: a Hann window of 400, Slaney's mel filters, log10, the top 8 decades, scaled).
use rustfft::{FftPlanner, num_complex::Complex};
use std::sync::LazyLock;

pub const SAMPLES: usize = 480_000;
pub const FRAMES: usize = 3000;
const N_FFT: usize = 400;
const HOP: usize = 160;
const BINS: usize = N_FFT / 2 + 1;
pub const MELS: usize = 80;

fn hz_to_mel(f: f64) -> f64 {
    let logstep = 27.0 / 6.4f64.ln();
    if f >= 1000.0 { 15.0 + (f / 1000.0).ln() * logstep } else { 3.0 * f / 200.0 }
}
fn mel_to_hz(m: f64) -> f64 {
    let logstep = 6.4f64.ln() / 27.0;
    if m >= 15.0 { 1000.0 * (logstep * (m - 15.0)).exp() } else { 200.0 * m / 3.0 }
}
fn linspace(a: f64, b: f64, n: usize) -> Vec<f64> {
    let step = (b - a) / (n - 1) as f64;
    (0..n).map(|i| a + step * i as f64).collect()
}

/// Slaney's mel filters, [MELS][BINS], as f32 (they go to a float multiplication).
static FILTERS: LazyLock<Vec<f32>> = LazyLock::new(|| {
    let mels = linspace(hz_to_mel(0.0), hz_to_mel(8000.0), MELS + 2);
    let freqs: Vec<f64> = mels.iter().map(|m| mel_to_hz(*m)).collect();
    let fft_freqs = linspace(0.0, 8000.0, BINS);
    let diff: Vec<f64> = (0..freqs.len() - 1).map(|i| freqs[i + 1] - freqs[i]).collect();
    let mut out = vec![0f32; MELS * BINS];
    for j in 0..BINS {
        let slope: Vec<f64> = freqs.iter().map(|f| f - fft_freqs[j]).collect();
        for i in 0..MELS {
            let down = -slope[i] / diff[i];
            let up = slope[i + 2] / diff[i + 1];
            let enorm = 2.0 / (freqs[i + 2] - freqs[i]);
            out[i * BINS + j] = (0f64.max(down.min(up)) * enorm) as f32;
        }
    }
    out
});
/// The periodic Hann window.
static WINDOW: LazyLock<Vec<f64>> = LazyLock::new(|| {
    let factor = 2.0 * std::f64::consts::PI / N_FFT as f64;
    (0..N_FFT).map(|i| 0.5 - 0.5 * (i as f64 * factor).cos()).collect()
});

/// The features of a piece of sound: [MELS][FRAMES].
pub fn features(audio: &[f32]) -> Vec<f32> {
    let mut wave = vec![0f32; SAMPLES];
    let n = audio.len().min(SAMPLES);
    wave[..n].copy_from_slice(&audio[..n]);
    // Reflected at both ends by half a window.
    let pad = N_FFT / 2;
    let w = SAMPLES - 1;
    let mut padded = vec![0f32; SAMPLES + 2 * pad];
    padded[pad..pad + SAMPLES].copy_from_slice(&wave);
    for i in 1..=pad {
        padded[pad - i] = wave[i];
        padded[w + pad + i] = wave[w - i];
    }
    let fft = FftPlanner::<f64>::new().plan_fft_forward(N_FFT);
    let mut power = vec![0f32; BINS * FRAMES];
    let mut buf = vec![Complex::new(0f64, 0f64); N_FFT];
    for i in 0..FRAMES {
        let at = i * HOP;
        for j in 0..N_FFT {
            buf[j] = Complex::new(padded[at + j] as f64 * WINDOW[j], 0.0);
        }
        fft.process(&mut buf);
        for j in 0..BINS {
            power[j * FRAMES + i] = (buf[j].re * buf[j].re + buf[j].im * buf[j].im) as f32;
        }
    }
    let mut mel = vec![0f32; MELS * FRAMES];
    for m in 0..MELS {
        let f = &FILTERS[m * BINS..(m + 1) * BINS];
        let row = &mut mel[m * FRAMES..(m + 1) * FRAMES];
        for (j, fj) in f.iter().enumerate() {
            if *fj == 0.0 {
                continue;
            }
            let p = &power[j * FRAMES..(j + 1) * FRAMES];
            for (r, x) in row.iter_mut().zip(p) {
                *r += fj * x;
            }
        }
    }
    let mut most = f32::NEG_INFINITY;
    for x in mel.iter_mut() {
        *x = (x.max(1e-10f32) as f64).log10() as f32;
        most = most.max(*x);
    }
    let floor = most as f64 - 8.0;
    for x in mel.iter_mut() {
        *x = (((*x as f64).max(floor) + 4.0) / 4.0) as f32;
    }
    mel
}
