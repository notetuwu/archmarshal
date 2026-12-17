// The person's own snippets as rows to edit, and to and from the file's form (VS Code's snippets JSON, comments and
// trailing commas allowed).
import i18n from "i18next";
import type { RawSnippets } from "../../ext/snippets/store";

export interface Row {
  id: number;
  name: string;
  prefix: string;
  description: string;
  scope: string;
  body: string;
}
let nextId = 1;
/** A new row's id. */
export const newId = () => nextId++;
const lines = (v: string | string[]) => (Array.isArray(v) ? v.join("\n") : v);
export const rowsOf = (raw: RawSnippets): Row[] =>
  Object.entries(raw).map(([name, s]) => ({
    id: newId(),
    name,
    prefix: Array.isArray(s.prefix) ? s.prefix.join(", ") : s.prefix,
    description: s.description || "",
    scope: s.scope || "",
    body: lines(s.body),
  }));
/** What went wrong, in words: a request that got no answer says so. */
export const friendly = (e: unknown) => {
  const m = (e as Error).message || String(e);
  return /failed to fetch|networkerror|load failed/i.test(m) ? i18n.t("codeTools:ask.noServer") : m;
};
export const whole = (r: Row) => !!r.prefix.trim() && !!r.body.trim();
/** The rows as the file has them: a name for each (its description, or its prefix), no two the same. */
export function rawOf(rows: Row[]): RawSnippets {
  const out: RawSnippets = {};
  for (const r of rows) {
    if (!whole(r)) continue;
    const prefixes = r.prefix
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean);
    let name = r.name || r.description.trim() || prefixes[0];
    for (let n = 2; name in out; n++) name = `${r.name || r.description.trim() || prefixes[0]} ${n}`;
    const scope = r.scope
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
      .join(",");
    out[name] = {
      prefix: prefixes.length === 1 ? prefixes[0] : prefixes,
      body: r.body.replace(/\r\n?/g, "\n").split("\n"),
      ...(r.description.trim() ? { description: r.description.trim() } : {}),
      ...(scope ? { scope } : {}),
    };
  }
  return out;
}
/** JSON as VS Code writes it: with comments, and commas after the last entry. */
export function parseJsonc(text: string): unknown {
  let out = "";
  for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      const start = i;
      for (i++; i < text.length && text[i] !== '"'; i++) if (text[i] === "\\") i++;
      out += text.slice(start, i + 1);
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
    } else if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end < 0 ? text.length : end + 1;
      out += " ";
    } else out += c;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}
