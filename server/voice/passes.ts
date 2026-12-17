// Turning a recording into text: a pass while it's spoken (settling a stretch or hearing the tail again), and the
// whole of it heard at once when it stops.
import { joinText } from "../../shared/voicetext";
import { RATE, isParakeet } from "./files";
import { cutAt, spoken, voiced, lost } from "./levels";
import { threadEngine, ready, transcribe, whenReady } from "./model";
import { type Session, tell, sofar, say } from "./session";

/** How often the tail is heard again: Parakeet is quick enough for four times a second, Whisper for two. */
const everyMs = () => (isParakeet(threadEngine) ? 250 : 450);

/** One pass: a stretch that ended with a pause is settled, or else the tail is heard again. Then the next, while
 *  there's new sound. */
export async function pass(s: Session): Promise<void> {
  if (s.busy || s.ended || !ready) return;
  // (Stopped: what's left is heard as one piece, pauses or not.)
  const [cut, forced] = s.stopping ? [0, false] : cutAt(s),
    end = s.length;
  // (Nothing new since the last pass, and nothing to settle.)
  if (!cut && end - s.upTo < RATE * 0.3 && !s.stopping) return;
  if (!cut && end - s.from < RATE * 0.6 && !s.stopping) return;
  // (The tail is heard again twice a second at most: more would only keep the processor busy.)
  const wait = cut || s.stopping ? 0 : s.began + everyMs() - Date.now();
  if (wait > 0) {
    clearTimeout(s.again);
    s.again = setTimeout(() => void pass(s), wait);
    return;
  }
  s.busy = true;
  s.began = Date.now();
  const to = cut || end;
  try {
    let text = "";
    if (spoken(s, s.from, to)) {
      // Which language: heard once there's a second or two, and once more when there's more to go by.
      const sure = s.language && (s.languageAt >= RATE * 4 || to - s.from < RATE * 4);
      const [a, b] = voiced(s, Math.max(0, s.from - RATE * 0.1), to);
      const r = await transcribe(s.audio.subarray(a, b), sure ? s.language : undefined);
      if (!sure) {
        s.language = r.language;
        s.languageAt = to - s.from;
      }
      // (PORTAL_VOICE_LOG=1: how long each pass took, to compare the engines.)
      if (process.env.PORTAL_VOICE_LOG)
        console.log(
          `voice: ${threadEngine} heard ${((to - s.from) / RATE).toFixed(1)} s in ${r.ms} ms${cut ? " (settled)" : ""}: ${JSON.stringify(r.text)}`,
        );
      text = lost(r.text) ? (cut ? "" : s.tail) : r.text;
      // (Words don't go away: Parakeet now and then hears nothing at all in a stretch it heard words in a moment ago,
      // a little shorter (measured: "In which app I am right now." for 1.7 s of it, "" for 2.2 s). The words stay.)
      if (!text.trim() && s.tail.trim()) text = s.tail;
    }
    if (s.ended) return;
    if (cut) {
      s.settled = joinText(s.settled, text, s.forced);
      s.from = cut;
      s.cuts.push(cut);
      s.forced = forced;
      s.tail = "";
      s.upTo = Math.max(s.upTo, cut);
    } else {
      s.tail = text;
      s.upTo = end;
    }
    say(s);
  } catch (e) {
    tell(s, { error: (e as Error).message });
  } finally {
    s.busy = false;
    for (const f of s.after.splice(0)) f();
  }
  if (!s.ended && !s.stopping) void pass(s);
}

/** The most that's heard in one go in the end: Parakeet hears a minute at once well (and quickly: 0.04 s for every
 *  second on four cores); Whisper hears 30 s at a time. */
const wholeMost = () => (isParakeet(threadEngine) ? RATE * 60 : RATE * 28);

/** The text of the whole recording, heard at once (from a little before the first word to a little after the last);
 *  one longer than wholeMost is heard in as few windows as fit, cut at its pauses, and joined. "" when nothing was
 *  said. Throws when the model fails, and null when it lost its way (the pieces heard so far are the text then). */
export async function whole(s: Session): Promise<string | null> {
  if (!spoken(s, 0, s.length)) return "";
  s.busy = true;
  try {
    // From a little before the first word to a little after the last: 0.12 s and 0.2 s of the room, past any softer
    // sound next to them. More quiet around it makes Parakeet worse, the more so the shorter it is (measured on 168
    // short phrases, "Wait.", "Yo, are you here?", "Bist du da?", German-accented: with half a second on either side,
    // as it was, 30% of the words wrong and 26 phrases heard as nothing at all; like this 20% and one; Parakeet Ultra
    // 18% → 14%; and on the long sentences of the bench 6.3% → 4.6%, Ultra 4.2% → 3.9%).
    const [a, b] = voiced(s, 0, s.length, 6, 10, true),
      most = wholeMost(),
      windows: [number, number, boolean][] = [];
    for (let from = a; from < b;) {
      if (b - from <= most) {
        windows.push([from, b, false]);
        break;
      }
      // The last pause that still fits, or else (nobody paused for a minute) as far as fits.
      const fits = s.cuts.filter((c) => c > from + RATE * 5 && c <= from + most);
      const to = fits.length ? fits[fits.length - 1] : from + most;
      windows.push([from, to, !fits.length]);
      from = to;
    }
    let text = "",
      forced = false;
    for (const [from, to, cutHard] of windows) {
      if (s.ended) return null;
      if (!spoken(s, from, to)) {
        forced = cutHard;
        continue;
      }
      const r = await transcribe(s.audio.subarray(from, to), s.language);
      if (!s.language) s.language = r.language;
      if (process.env.PORTAL_VOICE_LOG)
        console.log(
          `voice: ${threadEngine} heard all ${((to - from) / RATE).toFixed(1)} s in ${r.ms} ms: ${JSON.stringify(r.text)}`,
        );
      if (lost(r.text)) return null;
      text = joinText(text, r.text, forced);
      forced = cutHard;
    }
    // (Nothing at all, or less than half the words, where words were heard while it was spoken: the pieces are the
    // text then.)
    const count = (t: string) => t.split(/\s+/).filter((w) => /\p{L}/u.test(w)).length,
      before = count(sofar(s));
    if (before && count(text) < (before >= 4 ? before / 2 : 1)) return null;
    return text;
  } finally {
    s.busy = false;
    for (const f of s.after.splice(0)) f();
  }
}

// (Once the model is ready, every recording gets a pass.)
whenReady((s) => void pass(s));
