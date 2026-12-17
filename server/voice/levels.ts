// How loud the recording is where: finding the speaker's pauses, where to cut, and which parts have speech in them.
import { RATE } from "./files";
import type { Session } from "./session";

/** How loud each 20 ms of the sound is, for finding where the speaker pauses. */
export const FRAME = RATE / 50;
/** A pause: this long without speech. A stretch is cut at one once that much more sound has come after it (so it's
 *  a pause and not the gap in "eight…y"), and never shorter than MIN_STRETCH. */
const PAUSE_FRAMES = 18,
  MIN_STRETCH = RATE * 1.2;
/** Someone who doesn't pause: past this long the tail is cut anyway, at its quietest place in the later part. */
const LONG_TAIL = RATE * 14;

/** What counts as speech in this recording: well above its quietest moments (a microphone's own hiss), and above a
 *  least level. That least is low (-56 dBFS): a quiet microphone gives speech around -50 dBFS, and at 0.006, as it
 *  was, such speech was taken for silence and nothing was heard at all (measured: a sentence at -54 dBFS came back as
 *  "", at -48 dBFS half of it). */
export function speechLevel(s: Session): number {
  const sorted = [...s.loud].sort((a, b) => a - b),
    floor = sorted[Math.floor(sorted.length * 0.1)] || 0,
    loud = sorted[Math.floor(sorted.length * 0.9)] || 0;
  // (A recording that is nearly all speech, as conversation mode's are, from the first word to the last: its quietest
  // tenth is speech too, and three and a half times that would be louder than the speech itself.)
  return Math.max(0.0015, Math.min(floor * 3.5, loud * 0.25));
}
/** The first and last of frames a..b that are at `level` or above (null: none); with `low`, softer frames next to them
 *  (each within 0.3 s of what's kept) are taken in too. */
export function speechFrames(
  loud: number[],
  a: number,
  b: number,
  level: number,
  low?: number,
): [number, number] | null {
  let first = -1,
    last = -1;
  for (let f = a; f < b; f++)
    if (loud[f] >= level) {
      if (first < 0) first = f;
      last = f;
    }
  if (first < 0) return null;
  if (low !== undefined) {
    for (let f = first - 1; f >= a && f >= first - 15; f--) if (loud[f] >= low) first = f;
    for (let f = last + 1; f < b && f <= last + 15; f++) if (loud[f] >= low) last = f;
  }
  return [first, last];
}
/** Softer than speech, but more than the room: a quiet first word ("yo", said under the breath), a soft ending. */
export function softLevel(s: Session): number {
  const sorted = [...s.loud].sort((a, b) => a - b),
    floor = sorted[Math.floor(sorted.length * 0.1)] || 0,
    loud = sorted[Math.floor(sorted.length * 0.9)] || 0;
  return Math.max(0.0008, Math.min(floor * 2, loud * 0.06));
}
/** Where the tail can be cut: the middle of the last pause in it that has had time to be one, as a sample index (0:
 *  nowhere yet); and whether it had to be cut where there was no pause. */
export function cutAt(s: Session): [number, boolean] {
  const level = speechLevel(s),
    first = Math.ceil(s.from / FRAME),
    last = Math.floor(s.length / FRAME);
  let quiet = 0,
    best = 0;
  for (let f = first; f < last; f++) {
    if (s.loud[f] < level) {
      quiet++;
      continue;
    }
    // (Speech again after a pause: the pause before it is one to cut at, if there's enough before it.)
    if (quiet >= PAUSE_FRAMES) {
      const mid = (f - Math.floor(quiet / 2)) * FRAME;
      if (mid - s.from >= MIN_STRETCH) best = mid;
    }
    quiet = 0;
  }
  // (A pause that is still going on, long enough by now.)
  if (quiet >= PAUSE_FRAMES * 2) {
    const mid = (last - Math.floor(quiet / 2)) * FRAME;
    if (mid - s.from >= MIN_STRETCH) best = Math.max(best, mid);
  }
  if (best) return [best, false];
  if (s.length - s.from < LONG_TAIL) return [0, false];
  // No pause in a long while: the quietest quarter second between 8 and 12 seconds in.
  let at = 0,
    least = Infinity;
  for (let f = first + 400; f < first + 600 && f + 12 < last; f++) {
    let sum = 0;
    for (let k = 0; k < 12; k++) sum += s.loud[f + k];
    if (sum < least) {
      least = sum;
      at = (f + 6) * FRAME;
    }
  }
  return [at, true];
}
/** Whether anything is said in a stretch (silence given to Whisper comes back as words it made up). */
export function spoken(s: Session, from: number, to: number): boolean {
  const level = speechLevel(s);
  let n = 0;
  for (let f = Math.floor(from / FRAME); f < Math.floor(to / FRAME); f++)
    if (s.loud[f] >= level && ++n >= 6) return true;
  return false;
}
/** The part of a stretch that has speech in it, with a little room on each side. Parakeet gives nothing at all for a
 *  short phrase in a stretch that is mostly quiet ("I was thinking about, and" with a second of silence around it,
 *  measured: ""), which is what a pause in the middle of something said leaves on either side of a cut. */
export function voiced(s: Session, from: number, to: number, before = 15, after = 18, soft = false): [number, number] {
  const a = Math.floor(from / FRAME),
    b = Math.floor(to / FRAME),
    got = speechFrames(s.loud, a, b, speechLevel(s), soft ? softLevel(s) : undefined);
  if (!got) return [from, to];
  const [first, last] = got;
  return [Math.max(from, (first - before) * FRAME), Math.min(to, (last + after) * FRAME)];
}
/** A pass that lost its way: the same few letters over and over. */
export const lost = (text: string) => /(.{1,6}?)\1{5,}/.test(text);
