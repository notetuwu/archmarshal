// Attaching to the message being written: pictures and text files (picked, pasted or dropped), a long text that
// was pasted, and the reader for one of them.
import { useState } from "react";
import { formatList, formatNumber } from "../i18n/format";
import type { C1 } from "./ctx";
import { MOST_FILES, MOST_TEXT, shrink, TEXT_FILE } from "./helpers";
import type { Attached } from "./types";

export function useAttach(c: C1) {
  const { t, setAttached, setFileNote, attached, setText, box } = c;
  /** Pictures and text files, picked, pasted or dropped. Anything else is said, not sent. */
  async function attach(list: Iterable<File>) {
    const add: Attached[] = [],
      skipped: string[] = [];
    for (const f of list) {
      try {
        if (f.type.startsWith("image/")) add.push({ name: f.name || "picture", picture: await shrink(f) });
        else if ((f.type.startsWith("text/") || TEXT_FILE.test(f.name)) && f.size <= 300_000)
          add.push({ name: f.name, text: await f.text() });
        else skipped.push(f.name);
      } catch {
        skipped.push(f.name);
      }
    }
    setAttached((now) => [...now, ...add].slice(0, MOST_FILES));
    setFileNote(skipped.length ? t("attach.skipped", { files: formatList(skipped) }) : "");
  }
  /** A long text pasted into the box: attached as a text file ("Pasted text", "Pasted text 2"…) instead. Says so when
   *  it can't be, and then nothing is pasted (the box would cut it off without a word). */
  function attachPaste(pasted: string) {
    const whole = pasted.replace(/\r\n?/g, "\n");
    if (whole.length > MOST_TEXT) return setFileNote(t("attach.pasteTooLong", { max: formatNumber(MOST_TEXT) }));
    setAttached((now) => {
      const full = now.length >= MOST_FILES,
        names = new Set(now.map((f) => f.name));
      setFileNote(full ? t("attach.tooMany", { count: MOST_FILES }) : "");
      if (full) return now;
      let n = 1;
      while (names.has(n === 1 ? "Pasted text" : `Pasted text ${n}`)) n++;
      return [...now, { name: n === 1 ? "Pasted text" : `Pasted text ${n}`, text: whole, pasted: true }];
    });
  }
  /** The attachment being read (its place in `attached`), in the reader. */
  const [reading, setReading] = useState<number | null>(null);
  const read = reading === null ? null : attached[reading];
  /** Back into the box as typed text, at the end of what's there, and the chip goes. */
  function unattach(i: number) {
    const f = attached[i];
    if (!f || !("text" in f)) return;
    setText((now) => (now && !now.endsWith("\n") ? `${now}\n` : now) + f.text);
    setAttached((now) => now.filter((_, n) => n !== i));
    setReading(null);
    box.current?.focus();
  }
  return { attach, attachPaste, reading, setReading, read, unattach };
}
