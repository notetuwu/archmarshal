// What a model answered, made into what goes in at the cursor.
import type { Job } from "./request";
import { MARK, SIZES } from "./settings";

/** What a model answered, as what goes in at the cursor: without the wrapping and the repeats models add, and no
 *  longer than was asked for. */
export function tidy(raw: string, j: Job): string {
  let t = raw
    .replace(/\r\n?/g, "\n")
    .replace(/<think>[\s\S]*?<\/think>/g, "")
    .replace(/^[\s\S]*<\/think>/, "");
  const fence = /```[^\n]*\n([\s\S]*?)(?:\n```|$)/.exec(t);
  if (fence) t = fence[1];
  t = t.split(MARK).join("");
  // The start of the line the cursor is in, said again.
  const lineStart = j.before.slice(j.before.lastIndexOf("\n") + 1);
  if (lineStart.trim().length >= 2) {
    if (t.startsWith(lineStart)) t = t.slice(lineStart.length);
    else if (t.startsWith(lineStart.trimStart()) && lineStart.trimStart().length >= 3)
      t = t.slice(lineStart.trimStart().length);
  }
  // What stands after the cursor, said again at the end: the rest of the line, or the lines that follow.
  const lineRest = j.after.split("\n")[0].trimEnd();
  for (let k = Math.min(t.length, j.after.length, 600); k >= 8; k--)
    if (t.endsWith(j.after.slice(0, k)) && j.after.slice(0, k).trim().length >= 8) {
      t = t.slice(0, -k);
      break;
    }
  if (lineRest && t.trimEnd().endsWith(lineRest)) {
    const cut = t.trimEnd().slice(0, -lineRest.length);
    // (A closing bracket of its own, as in "bar()" before a ")", stays: only one too many is the line's.)
    const count = (s: string, re: RegExp) => (s.match(re) || []).length;
    if (lineRest.length >= 2 || count(t, /[)\]}]/g) > count(t, /[([{]/g) || !/[)\]}]/.test(lineRest)) t = cut;
  }
  // At the end of a line: a last line that is the very line that follows (the bracket that closes the block,
  // which the editor put there already).
  if (!lineRest && t.includes("\n")) {
    const next = j.after
        .split("\n")
        .slice(1)
        .find((l) => l.trim()),
      last = t.trimEnd().split("\n").pop()!;
    if (next !== undefined && last.trimEnd() === next.trimEnd()) t = t.trimEnd().slice(0, -last.length);
  }
  const lines = t.split("\n"),
    most = SIZES[j.size].lines;
  // (At the end of a line the suggestion may be the lines that follow: the line break in front doesn't count.)
  const lead = lines.findIndex((l) => l.trim());
  if (lead < 0) return "";
  t = lines
    .slice(0, lead + most)
    .join("\n")
    .trimEnd();
  return t.length > 6000 ? t.slice(0, 6000) : t;
}
