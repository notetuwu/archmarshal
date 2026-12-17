// What each frame of 20 ms is (heardFrame): how loud above the room, whether it's speech (by the voice activity model,
// or voiced by the plain rule), and so whether talk begins, goes on, or has ended.
import i18n from "i18next";
import type { Listener } from "./Listener";
import { talkLog } from "./log";
import {
  FRAME,
  KEEP,
  LEAST,
  MARGIN,
  MARGIN_STRICT,
  MAYBE_QUIET,
  MOST_FRAMES,
  SEND_FRAMES,
  SHORT_SPEECH,
  SPEECH,
  STILL,
  SURE_FRAMES,
  VOICED,
} from "./tuning";
import { beginUtterance, confirmTalk, dropUtterance, endUtterance, isTalk, sendFrames } from "./utterance";
import { endAfter } from "./words";

export function heardFrame(l: Listener, f: Int16Array) {
  l.n++;
  // How loud (without its average, so a microphone's offset doesn't count), and whether it's voiced.
  let mean = 0;
  for (let i = 0; i < FRAME; i++) mean += f[i];
  mean /= FRAME;
  let sum = 0;
  l.tail.copyWithin(0, FRAME);
  for (let i = 0; i < FRAME; i++) {
    const v = (f[i] - mean) / 32768;
    l.tail[FRAME + i] = v;
    sum += v * v;
  }
  const rms = Math.sqrt(sum / FRAME);
  if (l.vad) hear(l, l.tail.subarray(FRAME));
  l.peak = Math.max(l.peak, rms);
  if (l.n === 100 && l.peak === 0) {
    l.fail(i18n.t("voice:input.silent"), "retry");
    return;
  }
  // The room's own level: followed down at once, up slowly (about ten seconds to double), not while someone talks.
  if (!l.floor) l.floor = Math.max(rms, 0.0002);
  else if (rms < l.floor) l.floor += (rms - l.floor) * 0.3;
  else if (!l.utt) l.floor = Math.min(l.floor * 1.0035, Math.max(l.floor, rms));
  l.floor = Math.max(l.floor, 0.0002);
  const strict = l.opts.strict(),
    deaf = l.opts.deaf();
  const loud = rms > Math.max(l.floor * (strict ? MARGIN_STRICT : MARGIN), LEAST);
  // Speech: by the model when it's here (what it said of the last 32 ms), else voiced by the plain rule. Still talk,
  // for the end of it: by the model a lower bar (a soft ending); without it, loud is enough.
  const p = l.probs.length ? l.probs[l.probs.length - 1] : 0;
  const voiced = loud && (l.vad ? p >= SPEECH : isVoiced(l));
  const heard = loud && (!l.vad || p >= STILL);
  if (l.n % 2 === 0) l.hooks.level(deaf ? 0 : Math.max(0, Math.min(1, Math.log10(rms / l.floor) / 1.5)));
  l.recent.push({ loud, voiced });
  if (l.recent.length > 14) l.recent.shift();
  l.before.push(f);
  if (l.before.length > KEEP) l.before.shift();
  const u = l.utt;
  if (!u) {
    if (deaf) return;
    const look = l.recent.slice(strict ? -12 : -10),
      nLoud = look.filter((x) => x.loud).length,
      v = look.filter((x) => x.voiced).length;
    if (l.vad) {
      // The model's last pieces all speech (96 ms; 128 ms while a reply is spoken), and loud enough above the room
      // for some of the last 200 ms (240 ms).
      const k = strict ? 4 : 3,
        last = l.probs.slice(-k);
      if (loud && last.length === k && last.every((x) => x >= SPEECH) && nLoud >= (strict ? 6 : 4)) beginUtterance(l);
    } else if (loud && (strict ? nLoud >= 9 && v >= 5 : nLoud >= 7 && v >= 3)) beginUtterance(l);
    return;
  }
  u.frames++;
  u.pending.push(f);
  if (heard) {
    u.quiet = 0;
    if (l.vad ? voiced : loud) u.speech++;
  } else u.quiet++;
  if (voiced) u.voiced++;
  if (strict) u.strict = true;
  if (u.pending.length >= SEND_FRAMES) sendFrames(u);
  if (!u.sure && ((u.speech >= SURE_FRAMES && !l.opts.echo(u.text)) || (voiced && u.text && isTalk(l, u, u.text))))
    confirmTalk(l, u);
  if (!u.sure) {
    if (u.quiet < MAYBE_QUIET) return;
    // A maybe that ended: with the model, one that was speech for a while is heard out by the recogniser (a short
    // "Wait." or "What's up?" is over before its words come back, and was dropped); else it's dropped.
    if (l.vad && u.voiced >= SHORT_SPEECH) endUtterance(l, u);
    else {
      talkLog("nothing", u.text, l.at);
      dropUtterance(l);
      l.hooks.nothing();
    }
    return;
  }
  if (u.quiet * 20 >= endAfter(u.text, l.opts.patience?.() ?? 1) || u.frames >= MOST_FRAMES) endUtterance(l, u);
}

/** The voice activity model hears the frame's sound: every 512 samples, how likely it's speech. */
function hear(l: Listener, x: Float32Array) {
  let at = 0;
  while (at < x.length) {
    const n = Math.min(512 - l.filled, x.length - at);
    l.piece.set(x.subarray(at, at + n), l.filled);
    l.filled += n;
    at += n;
    if (l.filled === 512) {
      l.filled = 0;
      l.probs.push(l.vad!.step(l.piece));
      if (l.probs.length > 8) l.probs.shift();
    }
  }
}

/** Whether the last 40 ms repeat themselves at a voice's pitch. */
function isVoiced(l: Listener): boolean {
  const x = l.tail,
    n = x.length;
  let best = 0;
  for (let lag = 40; lag <= 200; lag += 2) {
    let xy = 0,
      xx = 0,
      yy = 0;
    for (let i = 0; i + lag < n; i += 2) {
      const a = x[i],
        b = x[i + lag];
      xy += a * b;
      xx += a * a;
      yy += b * b;
    }
    const r = xx && yy ? xy / Math.sqrt(xx * yy) : 0;
    if (r > best) {
      best = r;
      if (best >= VOICED) return true;
    }
  }
  return false;
}
