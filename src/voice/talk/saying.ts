// What conversation mode hands to the voice: a line said as it is (sayAloud), or a reply's pieces said and drawn as
// they're said (sayPaced); and waiting until it's said (whenSaid).
import { languageOf } from "../../../shared/sayable";
import { talkLog } from "../listen";
import type { Pace, Seg } from "../pace";
import { speak, speakLines } from "../talkSpeech";
import { changed } from "./store";

/** What was handed to the voice and isn't said yet (the first is being said), and the last thing handed. */
export const saying: { text: string }[] = [];
export const lastSaid = { text: "" };
export function sayAloud(text: string) {
  const e = { text };
  saying.push(e);
  lastSaid.text = text;
  changed();
  void speak(text).finally(() => {
    const i = saying.indexOf(e);
    if (i >= 0) saying.splice(i, 1);
    changed();
  });
}
/** Over once what was handed to the voice is said, or after `most` ms: a conversation says where it takes the person
 *  before the view changes. (A line just arrived is handed to the voice a moment later, so it looks after a beat.) */
export const whenSaid = (most = 5000) =>
  new Promise<void>((done) => {
    const t0 = Date.now();
    const look = () => {
      if (!saying.length || Date.now() - t0 >= most) done();
      else setTimeout(look, 80);
    };
    setTimeout(look, 300);
  });
/** Pieces of a reply (pace.ts) said by a real voice, and drawn as they're said: `at` is where the first of them is
 *  among the reply's pieces. A short piece goes with the next one, as speak.ts joins short sentences. */
export function sayPaced(pace: Pace, at: number, segs: Seg[]) {
  const lines: { first: number; last: number; text: string }[] = [];
  let held: { first: number; last: number; text: string } | null = null;
  segs.forEach((s, i) => {
    const k = at + i;
    if (!s.say) {
      if (held) {
        lines.push(held);
        held = null;
      }
      return;
    }
    const l = held ? { first: held.first, last: k, text: `${held.text} ${s.say}` } : { first: k, last: k, text: s.say };
    held = null;
    if (l.text.length < 24 && i < segs.length - 1) held = l;
    else lines.push(l);
  });
  if (held) lines.push(held);
  if (!lines.length) return;
  const text = lines.map((l) => l.text).join(" "),
    e = { text },
    last = lines[lines.length - 1].last;
  saying.push(e);
  lastSaid.text = text;
  changed();
  // (The reply's language so far: a line that is mostly a number and a currency is said in it.)
  const lang = languageOf(pace.segs.map((s) => s.say).join(" "));
  // (The log has when each line's sound starts, how long it lasts, and when it's over: what the drawing keeps to.)
  void speakLines(
    lines.map((l) => ({
      text: l.text,
      begin: (t) => {
        talkLog("line-on", `${t.dur.toFixed(2)}s ${l.text}`);
        pace.begin(l.first, l.last, l.text, t);
      },
      end: () => {
        talkLog("line-off", l.text);
        pace.end(l.last);
      },
    })),
    { lang },
  )
    // (Said, or stopped: what was handed to the voice shows whole either way.)
    .finally(() => {
      pace.end(last);
      const i = saying.indexOf(e);
      if (i >= 0) saying.splice(i, 1);
      changed();
    });
}
