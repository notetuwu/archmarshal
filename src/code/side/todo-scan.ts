// What counts as a to-do in a line of a file (the To-dos tab, TodoPanel.tsx): a TODO, FIXME, BUG, HACK, NOTE or XXX
// that starts a comment (or "@todo" and the like in a doc comment), and a "[ ]" or "[x]" box at the start of a list
// item or of a comment. Read a line at a time, as the Todo Tree extension does: what opens a comment depends on the
// kind of file (by its name), and in Markdown and plain text a line's own start counts. The server
// (server/code/todos.ts) only picks out the lines that could be one (MAYBE, which it has too); what they are is
// decided here, for the files on disk and for the text in the editor alike.

export type Tag = "todo" | "fixme" | "bug" | "hack" | "xxx" | "note";
/** A to-do's kind: one of the words, or a box that's open or ticked. */
export type Kind = Tag | "open" | "done";
export interface Found {
  kind: Kind;
  /** Where the word or the box starts and ends in the line (columns from 1). */
  col: number;
  endCol: number;
  /** What it says (the rest of the line, without what closes a comment). */
  text: string;
}

/** What a line must have to be looked at at all. */
export const MAYBE = /\b(?:TODO|FIXME|BUG|HACK|NOTE|XXX)\b|@(?:todo|fixme|bug|hack|note|xxx)\b|\[[ xX]\]/;

// What opens a comment, per family of languages (each is looked for anywhere in the line).
const SLASH = /(?<![:\\])\/\/[/!]?|\/\*+!?|^\s*\*+(?!\/)/g,
  HASH = /(?<![^\s])#+!?|"""|'''/g,
  HTML = /<!--+/g;
const DASH = /(?<![^\s])--+\[*/g,
  SEMI = /(?<![^\s]);+/g,
  PCT = /(?<![^\s])%+/g,
  REM = /(?<![^\s])(?:rem\b|::)/gi;
/** Markdown and plain text: the line's start, past a quote, a heading, a list's mark and the start of bold or code. */
const PROSE = /^\s*(?:>\s*)*(?:#{1,6}\s+)?(?:(?:[-*+]|\d+[.)])\s+)?(?:\*\*|__|`)?/g;
const STYLES: [RegExp, RegExp[]][] = [
  [/\.(md|markdown|mdx|txt|text|rst|adoc|org)$|(^|\/)(todo|notes?|readme|changelog|changes|roadmap)$/i, [PROSE, HTML]],
  [
    /\.(jsx?|tsx?|[mc][jt]s|c|h|cc|cpp|cxx|hpp|cs|java|kts?|swift|go|rs|scala|dart|s?css|less|jsonc?|json5|groovy|gradle|mm?|zig|proto|glsl|wgsl)$/i,
    [SLASH],
  ],
  [/\.(vue|svelte|astro|html?|xml|xaml|php|ejs|hbs|njk)$/i, [SLASH, HTML, HASH]],
  [
    /\.(py|pyi|rb|sh|bash|zsh|fish|ya?ml|toml|pl|pm|r|ps[md]?1|conf|cfg|env|nix|tf|exs?|jl|cmake|mk|properties|graphql|gql)$|(^|\/)(dockerfile|makefile|rakefile|gemfile|justfile|\.[a-z]+(rc|ignore)|\.env(\.[\w.]+)?)$/i,
    [HASH],
  ],
  [/\.(sql|lua|hs|elm|adb|ads)$/i, [DASH, SLASH]],
  [/\.(lisp|cljs?|edn|el|scm|rkt|asm|s|ini)$/i, [SEMI, HASH]],
  [/\.(tex|sty|cls|bib|erl|hrl)$/i, [PCT]],
  [/\.(bat|cmd)$/i, [REM]],
];
/** A file of a kind not listed: the usual ways to open a comment. */
const ANY = [SLASH, HASH, HTML];
const styleOf = (path: string) => STYLES.find(([re]) => re.test(path))?.[1] || ANY;

/** Right after what opens the comment: a list's mark at most, then the word (with a name in brackets and a colon,
 *  as some write them; not the start of a longer word or of a file's name, "TODO.md") or the box. */
const BODY =
  /\s*(?:[-*+]\s+)?(?:(?:@(todo|fixme|bug|hack|note|xxx|TODO|FIXME|BUG|HACK|NOTE|XXX)|(TODO|FIXME|BUG|HACK|NOTE|XXX))(?![\w-]|\.\w)(?:\s*\([^)]{0,40}\))?(?:\*\*|__|`)?\s*[:：]?\s*|\[([ xX])\](?=\s|$)\s*)/y;
/** What closes a comment at a line's end. */
const TAIL = /\s*(?:\*+\/\}?|--+>|\]\]|"""|''')\s*$/;

/** What a line of a file is, if it is a to-do. */
export function scanLine(path: string, line: string): Found | null {
  if (!MAYBE.test(line)) return null;
  for (const opener of styleOf(path)) {
    opener.lastIndex = 0;
    for (let m = opener.exec(line); m; m = opener.exec(line)) {
      BODY.lastIndex = m.index + m[0].length;
      const b = BODY.exec(line);
      if (b) {
        const word = b[1] || b[2],
          mark = word ? (b[1] ? `@${word}` : word) : `[${b[3]}]`,
          at = line.indexOf(mark, m.index + m[0].length);
        const text = line
          .slice(b.index + b[0].length)
          .replace(TAIL, "")
          .trim();
        // In prose a heading that is only the word ("## TODO") names a part of the page, and "NOTE that…" is a
        // sentence: neither is something to do.
        if (opener === PROSE && word && ((!text && m[0].includes("#")) || (word === "NOTE" && !/[:：]/.test(b[0]))))
          break;
        return {
          kind: word ? (word.toLowerCase() as Tag) : b[3] === " " ? "open" : "done",
          col: at + 1,
          endCol: at + 1 + mark.length,
          text,
        };
      }
      if (!m[0].length) break; // (the line's start, found once)
    }
  }
  return null;
}

/** The to-dos in a text (an open file's, as the editor has it): each with its line (from 1) and the line's own text. */
export function scanText(path: string, text: string): (Found & { line: number; src: string })[] {
  const out: (Found & { line: number; src: string })[] = [];
  if (!MAYBE.test(text)) return out;
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].length > 2000) continue;
    const f = scanLine(path, lines[i]);
    if (f) out.push({ ...f, line: i + 1, src: lines[i] });
  }
  return out;
}
