// What the Search tab (SearchPanel.tsx) and the server's search (server/code/search.ts) agree on: what a search asks,
// what comes back, how the pattern is made, and how matches are replaced in a text. The server finds; replacing is
// done here, on the text of the editor (an open file) or of the disk (the rest), for exactly the matches that were
// listed: one that isn't there anymore, because the file changed since, is left alone and counted.

export interface Ask {
  query: string;
  matchCase: boolean;
  wholeWord: boolean;
  regex: boolean;
}
/** A match: its line and columns (from 1; `endCol` is just past it), and the line cut around it: `text`, in which the
 *  match starts at `at` and is `len` long (`cut`: something other than blanks was left off the front). */
export interface Match {
  line: number;
  col: number;
  endCol: number;
  text: string;
  at: number;
  len: number;
  cut?: boolean;
}
export interface FoundFile {
  root: number;
  path: string;
  matches: Match[];
}
export interface Found {
  files: FoundFile[];
  count: number;
  more?: "many" | "slow";
  looked: number;
  cancelled?: boolean;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The pattern for one line (the same as the server's `patternOf`). Throws for a regular expression that isn't one.
 *  A whole word asks for a word's edge only at an end of plain text that is a letter or digit. */
export function patternOf(a: Ask): RegExp {
  let src = a.regex ? a.query : escape(a.query);
  if (a.wholeWord)
    src = `${a.regex || /^\w/.test(a.query) ? "\\b" : ""}(?:${src})${a.regex || /\w$/.test(a.query) ? "\\b" : ""}`;
  return new RegExp(src, a.matchCase ? "g" : "gi");
}
/** Why a search can't be made of what was typed (null: it can). */
export function wrongWith(a: Ask): string | null {
  if (!a.regex) return null;
  try {
    patternOf(a);
    return null;
  } catch (e) {
    return String((e as Error).message).replace(/^Invalid regular expression: (\/.*\/[a-z]*: )?/, "");
  }
}

/** What goes in a match's place. With a regular expression, `$1` is its first group, `$&` all of it, `$$` a dollar,
 *  and `\n` and `\t` a new line and a tab; otherwise the text as typed. */
export function expand(to: string, m: RegExpExecArray, regex: boolean): string {
  if (!regex) return to;
  return to.replace(
    /\$(\$|&|\d{1,2}|<([^>]*)>)|\\([nt\\])/g,
    (all, d: string | undefined, name: string | undefined, esc: string | undefined) => {
      if (esc) return esc === "n" ? "\n" : esc === "t" ? "\t" : "\\";
      if (d === "$") return "$";
      if (d === "&") return m[0];
      if (name != null) return m.groups?.[name] ?? "";
      let n = Number(d);
      // ("$12" with one group is the first group and a 2, as String.replace has it.)
      if (n >= m.length && d!.length === 2) {
        n = Number(d![0]);
        return n > 0 && n < m.length ? (m[n] ?? "") + d![1] : all;
      }
      return n > 0 && n < m.length ? (m[n] ?? "") : all;
    },
  );
}

export interface Change {
  from: number;
  to: number;
  insert: string;
}
/** The changes that replace the listed matches in a text (its lines may end in "\r\n"; a byte-order mark in front
 *  isn't counted, as the search didn't count it). `missed`: listed matches that aren't there anymore. */
export function changesFor(
  text: string,
  a: Ask,
  to: string,
  matches: { line: number; col: number; endCol: number }[],
): { changes: Change[]; missed: number } {
  const re = patternOf(a);
  const byLine = new Map<number, Map<number, number>>();
  for (const m of matches) {
    let l = byLine.get(m.line);
    if (!l) byLine.set(m.line, (l = new Map()));
    l.set(m.col, m.endCol);
  }
  const changes: Change[] = [];
  let missed = 0,
    from = text.charCodeAt(0) === 0xfeff ? 1 : 0,
    line = 1;
  const last = Math.max(0, ...byLine.keys());
  for (; line <= last && from <= text.length; line++) {
    let end = text.indexOf("\n", from);
    if (end < 0) end = text.length;
    const want = byLine.get(line);
    if (want) {
      const s = text.slice(from, end > from && text.charCodeAt(end - 1) === 13 ? end - 1 : end);
      re.lastIndex = 0;
      for (let k = re.exec(s); k; k = re.exec(s)) {
        if (!k[0]) {
          re.lastIndex++;
          continue;
        }
        if (want.get(k.index + 1) !== k.index + k[0].length + 1) continue;
        want.delete(k.index + 1);
        changes.push({ from: from + k.index, to: from + k.index + k[0].length, insert: expand(to, k, a.regex) });
      }
      missed += want.size;
      byLine.delete(line);
    }
    from = end + 1;
  }
  for (const l of byLine.values()) missed += l.size; // (lines the text doesn't have anymore)
  return { changes, missed };
}
/** A text with changes made to it (they're in order and don't overlap). New lines put in take the text's own ending. */
export function withChanges(text: string, changes: Change[]): string {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  let out = "",
    at = 0;
  for (const c of changes) {
    out += text.slice(at, c.from) + (eol === "\n" ? c.insert : c.insert.replace(/\r?\n/g, eol));
    at = c.to;
  }
  return out + text.slice(at);
}

/** What a listed match would become, for showing it beside the match (null: it can't be said from the cut line). */
export function preview(m: Match, a: Ask, to: string): string | null {
  if (!a.regex) return to;
  try {
    const re = patternOf(a);
    re.lastIndex = m.at;
    const k = re.exec(m.text);
    return k && k.index === m.at && k[0].length === m.len ? expand(to, k, true) : to;
  } catch {
    return null;
  }
}

/** A match's line as a row shows it, when the row has room for `fit` characters: whole if the match is in sight,
 *  else cut in front (from a word's start where it can) so the match and a little after it are; `extra`: the
 *  characters shown beside the match (what would replace it). */
export function shownOf(m: Match, fit: number, extra = 0): { text: string; at: number; cut: boolean } {
  const lead = Math.max(6, Math.min(24, fit - m.len - extra - 10));
  if (m.at <= lead || m.at + m.len + extra + 4 <= fit) return { text: m.text, at: m.at, cut: !!m.cut };
  let from = m.at - lead;
  const space = m.text.slice(from, m.at).search(/[\s(,{[]\S/);
  if (space >= 0 && from + space + 1 < m.at) from += space + 1;
  return { text: m.text.slice(from), at: m.at - from, cut: true };
}
