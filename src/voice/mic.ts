// The microphone, as voice input (Voice.tsx) and conversation mode's listener (listen/) both open it: what's asked of
// it, why it was refused, the tap that collects its sound, and its sound brought down to the 16 kHz the server wants.
import i18n from "i18next";

/** What the server wants: one channel, 16,000 samples a second, as 16-bit numbers. */
export const RATE = 16000;

/** Collects what the microphone hears, in the sound thread (so nothing is lost while the page is busy). */
export const TAP = `registerProcessor("tap", class extends AudioWorkletProcessor { process(inputs) { const c = inputs[0] && inputs[0][0]; if (c) this.port.postMessage(c.slice(0)); return true; } });`;
/** What the microphone is asked for: the browser's echo canceller (so a reply coming out of the speakers isn't heard
 *  back), its noise suppression, and its gain control. */
export const MIC: MediaTrackConstraints = {
  channelCount: 1,
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};
/** Why the microphone couldn't be had, in words. */
export function micRefused(e: unknown): string {
  const name = (e as DOMException)?.name;
  return name === "NotAllowedError" || name === "SecurityError"
    ? i18n.t("voice:input.micBlocked")
    : name === "NotFoundError" || name === "OverconstrainedError"
      ? i18n.t("voice:input.micMissing")
      : name === "NotReadableError"
        ? i18n.t("voice:input.micBusy")
        : i18n.t("voice:input.micError", { error: (e as Error)?.message || name });
}

/** Brings the microphone's sound down to 16 kHz as it comes, carried over from one piece to the next. Each sample out
 *  is the sound around its moment through a low-pass filter (a windowed sinc, 12 of its swings on each side, cut just
 *  below 8 kHz), so what's too high for 16 kHz is taken out instead of folding back down as a hiss over the "s" and
 *  "f" sounds the recogniser tells words apart by; and it works for any rate (44.1 kHz too), not only whole multiples.
 *  (It was the average of the samples each one covers: at 48 kHz that lets through two thirds to a third of what
 *  lies between 8 and 12 kHz.) About a thousandth of a second late. */
export function downTo16k(rate: number) {
  const step = rate / RATE,
    fc = (0.5 / Math.max(1, step)) * 0.92,
    half = Math.ceil(12 / (2 * fc)),
    P = 64;
  // The filter, one side of it, at 64 points between two samples.
  const table = new Float32Array(half * P + 2);
  for (let j = 0; j < table.length; j++) {
    const t = j / P,
      x = 2 * fc * t,
      sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
    table[j] =
      t > half
        ? 0
        : 2 * fc * sinc * (0.42 + 0.5 * Math.cos((Math.PI * t) / half) + 0.08 * Math.cos((2 * Math.PI * t) / half));
  }
  let buf = new Float32Array(0),
    base = 0,
    n = 0;
  return (chunks: Float32Array[]): Int16Array => {
    const more = chunks.reduce((a, c) => a + c.length, 0);
    if (more) {
      const all = new Float32Array(buf.length + more);
      all.set(buf);
      let at = buf.length;
      for (const c of chunks) {
        all.set(c, at);
        at += c.length;
      }
      buf = all;
    }
    const out: number[] = [];
    for (;;) {
      const c = n * step,
        lo = Math.ceil(c - half),
        hi = Math.floor(c + half);
      if (hi >= base + buf.length) break;
      let s = 0,
        w = 0;
      for (let k = lo; k <= hi; k++) {
        const t = Math.abs(k - c) * P,
          j = t | 0,
          h = table[j] + (table[j + 1] - table[j]) * (t - j);
        if (k >= base) s += buf[k - base] * h;
        w += h;
      }
      out.push(Math.max(-32768, Math.min(32767, Math.round((s / w) * 32767))));
      n++;
    }
    // (What no sample out needs any more is let go.)
    const used = Math.floor(n * step - half) - base;
    if (used > 0) {
      buf = buf.slice(used);
      base += used;
    }
    return Int16Array.from(out);
  };
}
