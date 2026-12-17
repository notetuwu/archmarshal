// Reading an answer aloud: from its start (readAnswer), or as it's written (followAnswer), and which one is being read
// (useReading).
import { useEffect, useState } from "react";
import { SENTENCE_ENDS } from "../../../shared/sayable";
import { speakable } from "./markdown";
import { speak } from "./queue";
import { hushed, readingWatchers, rs, setReading } from "./reading-state";
import { q } from "./state";
import { stopSpeaking } from "./stop";

/** Reads an answer aloud from its start (what was being read stops). */
export function readAnswer(key: string, markdown: string) {
  stopSpeaking();
  const text = speakable(markdown);
  setReading({ key, said: text });
  void speak(text).then(() => {
    if (rs.reading?.key === key) setReading(null);
  });
}

/** An answer being written, read as it comes: each time more of it is there, the sentences that are whole by now and
 *  weren't said yet are queued. `done`: it's whole, the rest goes too. Only one answer at a time is followed: another
 *  one already being read keeps going. */
export function followAnswer(key: string, markdown: string, done: boolean) {
  if (hushed.has(key) || (rs.reading && rs.reading.key !== key && (q.speaking || q.lines.length))) return;
  if (!rs.reading || rs.reading.key !== key) setReading({ key, said: "" });
  const r = rs.reading!;
  const text = speakable(markdown);
  // What's whole: up to the last end of a sentence that more text follows (all of it once the answer is done).
  let upTo = text.length;
  // (Where sentences end as `sentences` cuts them, so "am 3." isn't said apart from "Oktober" that comes next.)
  if (!done) {
    const m = [...text.matchAll(SENTENCE_ENDS)].pop(),
      nl = text.lastIndexOf("\n", text.length - 1);
    upTo = Math.max(m ? m.index! : 0, nl > 0 && nl < text.length - 1 ? nl : 0);
  }
  // Where what was said ends in the text as it is now (a mark of Markdown that closed since can shift it a little).
  let from = r.said.length;
  if (!text.startsWith(r.said)) {
    const tail = r.said.slice(-40),
      i = tail ? text.lastIndexOf(tail) : -1;
    if (i >= 0) from = i + tail.length;
  }
  if (upTo <= from) {
    if (done && !q.speaking && !q.lines.length) setReading(null);
    return;
  }
  r.said = text.slice(0, upTo);
  void speak(text.slice(from, upTo)).then(() => {
    if (done && rs.reading === r && !q.lines.length) setReading(null);
  });
}

/** Whether this answer is the one being read. */
export function useReading(key: string): boolean {
  const [on, setOn] = useState(rs.reading?.key === key);
  useEffect(() => {
    const f = (k: string | null) => setOn(k === key);
    readingWatchers.add(f);
    f(rs.reading?.key ?? null);
    return () => {
      readingWatchers.delete(f);
    };
  }, [key]);
  return on;
}
