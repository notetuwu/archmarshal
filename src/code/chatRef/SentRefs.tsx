// The references of a sent message, as chips.
import { useState } from "react";
import i18n from "i18next";
import { FileCode } from "lucide-react";
import { baseName } from "../files";
import { TextReader } from "../../TextReader";
import { linesOf, refWords, type SentRef } from "./refs";
import { sourceOf } from "./registry";

/** The references of a sent message, as chips: a click opens the file at its lines in the code view it's in, or (no
 *  code view, and its text went along) shows the text. */
export function SentRefs({ refs }: { refs: SentRef[] }) {
  const [reading, setReading] = useState<SentRef | null>(null);
  return (
    <>
      {refs.map((r, i) => (
        <button
          key={i}
          type="button"
          className="att-tile sent-file sent-ref"
          title={refWords(r)}
          onClick={(e) => {
            const s = sourceOf(e.currentTarget);
            if (s?.open(r)) return;
            if (r.text != null) setReading(r);
            else s?.say(i18n.t("code:chatRef.gone", { file: r.file }));
          }}
        >
          <FileCode />
          <span className="att-name">{baseName(r.file)}</span>
          {r.from ? <small>{linesOf(r)}</small> : null}
        </button>
      ))}
      {reading && <TextReader title={refWords(reading)} text={reading.text || ""} onClose={() => setReading(null)} />}
    </>
  );
}
