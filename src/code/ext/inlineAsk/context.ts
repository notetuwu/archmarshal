// What's sent along with every question of the box: the code as it is now (cut when it's very long), and some of
// the file around it, before and after.
import { language } from "@codemirror/language";
import i18n from "i18next";
import { fileOf, hostOf } from "../shared";
import type { AskReq } from "../inlineAsk-store";
import { AFTER_CHARS, AFTER_LINES, BEFORE_CHARS, BEFORE_LINES, CODE_CHARS, plural } from "./helpers";
import { lastLine } from "./field";
import type { AskModel } from "./model";

/** A string: why nothing can be sent (the box isn't in the text any more). */
export function askContext(m: AskModel): Omit<AskReq, "model" | "turns" | "question"> | string {
  const a = m.where();
  if (!a) return i18n.t("codeTools:ask.detached");
  const st = m.view.state,
    doc = st.doc,
    path = st.facet(fileOf),
    host = st.facet(hostOf),
    at = host?.locate(path);
  const first = doc.lineAt(a.from),
    last = lastLine(a, doc);
  let code = st.sliceDoc(a.from, a.to);
  if (code.length > CODE_CHARS)
    code = `${code.slice(0, CODE_CHARS)}\n… (cut: it goes on for ${plural(doc.lineAt(a.to).number - doc.lineAt(a.from + CODE_CHARS).number, "more line")})`;
  const b0 = doc.line(Math.max(1, first.number - BEFORE_LINES)),
    a1 = doc.line(Math.min(doc.lines, last.number + AFTER_LINES));
  let before = first.number > 1 ? doc.sliceString(b0.from, first.from).replace(/\n$/, "") : "",
    beforeFrom = b0.number;
  while (before.length > BEFORE_CHARS && before.includes("\n")) {
    before = before.slice(before.indexOf("\n") + 1);
    beforeFrom++;
  }
  let after = last.number < doc.lines ? doc.sliceString(doc.line(last.number + 1).from, a1.to) : "";
  while (after.length > AFTER_CHARS && after.includes("\n")) after = after.slice(0, after.lastIndexOf("\n"));
  const ext = /\.([\w+-]+)$/.exec(path)?.[1] || "";
  return {
    path,
    ...(at ? { root: at.root, rel: at.rel } : {}),
    language: st.facet(language)?.name || ext,
    lines: { from: first.number, to: last.number },
    kind: m.kind,
    ...(m.name ? { name: m.name } : {}),
    code,
    before: before.slice(-BEFORE_CHARS),
    beforeFrom,
    after: after.slice(0, AFTER_CHARS),
    afterFrom: last.number + 1,
  };
}
