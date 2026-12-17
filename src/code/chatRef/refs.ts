// What a reference is, and how it's written into a message and read back out of a sent one.
import i18n from "i18next";
import { baseName } from "../files";

/** A file, or some of its lines, to go along with a message. */
export interface Ref {
  /** The file as the code view names it ("src/app.ts"; "[docs]/x.md" in another folder of the project). */
  path: string;
  /** The folder it's in (absolute) and its path there. */
  root: string;
  rel: string;
  /** The file as the model is told it: its path in the chat's folder, or the whole path when it's in another one. */
  file: string;
  /** The lines (from 1), when only some are meant. */
  from?: number;
  to?: number;
  /** The text the ordinary chat sends (the lines, or the file): read when the chip was added. null: it couldn't be. */
  text?: string | null;
}
/** A reference as it was sent (read back out of a message). */
export interface SentRef {
  file: string;
  from?: number;
  to?: number;
  text?: string;
}

export const keyOf = (r: { file: string; from?: number; to?: number }) => `${r.file}#${r.from || ""}-${r.to || ""}`;
export const linesOf = (r: { from?: number; to?: number }) =>
  r.from ? (r.to && r.to !== r.from ? `${r.from}-${r.to}` : `${r.from}`) : "";
export const slash = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "");
/** "chat.ts:120-134" */
export const refLabel = (r: { file: string; from?: number; to?: number }) =>
  `${baseName(r.file)}${r.from ? `:${linesOf(r)}` : ""}`;
/** "server/chat/, lines 120–134", in the page's language (shown, never sent). */
export const refWords = (r: { file: string; from?: number; to?: number }) =>
  !r.from
    ? r.file
    : r.to && r.to !== r.from
      ? i18n.t("code:chatRef.lines", { file: r.file, from: r.from, to: r.to })
      : i18n.t("code:chatRef.line", { file: r.file, line: r.from });
/** The most of a file's text an ordinary chat is sent for one reference. */
const MOST_TEXT = 100_000;
export const MOST_REFS = 12;

// ---- What the model is sent ----
/** The line (and, in an ordinary chat, the text) a reference adds to a message. `auto`: it's the chip that follows
 *  the editor, not one added on purpose. */
export function refBlock(r: Ref, code: boolean, auto = false): string {
  const at = r.from ? `#L${linesOf(r)}` : "";
  if (code) {
    // (Claude Code's own way of naming a file and its lines; a path with a space in it is in quotes.)
    const name = /\s/.test(r.file) ? `"${r.file}"` : r.file;
    const note = auto
      ? r.from
        ? "selected in the editor; read those lines in the file"
        : "open in the editor; it may or may not matter here"
      : r.from
        ? "read those lines in the file"
        : "read the file";
    return `\n\n[Reference: @${name}${at} (${note})]`;
  }
  const name = /\s/.test(r.file) ? `"${r.file}"` : r.file;
  if (r.text == null) return `\n\n[Reference: ${name}${at} (its text couldn't be read)]`;
  if (r.text.length > MOST_TEXT)
    return `\n\n[Reference: ${name}${at} (too long to include here: ${r.text.split("\n").length.toLocaleString("en")} lines)]`;
  // (A fence longer than any run of backticks in the text, so the text stays as it is.)
  const fence = "`".repeat(Math.max(3, ...[...r.text.matchAll(/`+/g)].map((m) => m[0].length + 1)));
  const lang = /\.([a-z0-9]+)$/i.exec(r.file)?.[1]?.toLowerCase() || "";
  return `\n\n[Reference: ${name}${at} (${r.from ? "its text is below" : "the whole file, below"})]\n${fence}${lang}\n${r.text.replace(/\n$/, "")}\n${fence}`;
}
const SENT =
  /\n*\[Reference: @?(?:"([^"\n]+)"|([^\s\]]+?))(?:#L(\d+)(?:-(\d+))?)?(?: \([^)\n]*\))?\](?:\n(`{3,})[^\n]*\n([\s\S]*?)\n\5)?/g;
/** A sent message's text without its references, and the references. */
export function splitRefs(text: string): { said: string; refs: SentRef[] } {
  if (!text.includes("[Reference: ")) return { said: text, refs: [] };
  const refs: SentRef[] = [];
  const said = text.replace(
    SENT,
    (
      _all,
      quoted: string | undefined,
      plain: string | undefined,
      from?: string,
      to?: string,
      _f?: string,
      body?: string,
    ) => {
      refs.push({
        file: quoted || plain || "",
        ...(from ? { from: Number(from), to: Number(to || from) } : {}),
        ...(body != null ? { text: body } : {}),
      });
      return "";
    },
  );
  return { said, refs };
}
