// Markdown as a language server writes it (a doc comment, a docstring), made into elements for the hover and the
// parameters' box: paragraphs, lists, code (fenced, coloured as the editor colours it), headings, quotes, tables,
// rules, and in a line: `code`, bold, italic, struck, links. It builds elements and text only (never HTML from the
// text), so whatever a package wrote in its comments can't put anything of its own into the page: HTML tags show as
// what was typed. Small on purpose: this is what doc comments use, not all of Markdown.
import i18n from "i18next";
import { language, highlightingFor, LanguageDescription, type Language } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { highlightCode } from "@lezer/highlight";
import type { EditorState } from "@codemirror/state";

/** What the text is shown with: the editor's state (for the colours), and what a link to a file does. */
export interface MdHost {
  state: EditorState;
  /** A link to a place in a file ("file:///c:/x/lib.ts#42,17"): opens it. */
  openFile(uri: string): void;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

// ---- Code, coloured as the editor colours it ----
/** TypeScript and JavaScript are one family: a ```ts block in a .tsx file is coloured by that file's language. */
const TS = new Set([
  "ts",
  "typescript",
  "tsx",
  "typescriptreact",
  "js",
  "javascript",
  "jsx",
  "javascriptreact",
  "mts",
  "cts",
  "mjs",
  "cjs",
]);
export const isTs = (lang: Language | null) => !!lang && TS.has(lang.name);
/** The language a block names; without a name (or with the file's own), the file's. One that isn't loaded yet is
 *  fetched for the next time, and the block is plain this once. */
function langOf(state: EditorState, name: string): Language | null {
  const own = state.facet(language),
    n = name.toLowerCase();
  if (!n) return own;
  if (own && (own.name === n || (TS.has(n) && TS.has(own.name)))) return own;
  const desc = LanguageDescription.matchLanguageName(languages, n, true);
  if (!desc) return null;
  if (desc.support) return desc.support.language;
  void desc.load().catch(() => {});
  return null;
}
/** Writes code into an element in the editor's colours. `skip`: that many characters at the start were put before
 *  the code only so that it reads as a whole statement, and aren't shown. `mark`: a stretch of what's shown that
 *  gets a class of its own (the parameter being typed). `take`: how much is shown after the skipped start. */
export interface Mark {
  from: number;
  to: number;
  cls: string;
}
export function paint(
  into: HTMLElement,
  state: EditorState,
  code: string,
  lang: Language | null,
  skip = 0,
  mark?: Mark,
  take = Infinity,
) {
  let pos = -skip,
    marked: HTMLElement | null = null;
  const put = (text: string, cls: string) => {
    // (Cut where the hidden start ends and where the marked stretch begins and ends.)
    while (text && pos < take) {
      if (pos + text.length > take && pos >= 0) text = text.slice(0, take - pos);
      if (pos < 0) {
        const n = Math.min(text.length, -pos);
        pos += n;
        text = text.slice(n);
        continue;
      }
      const inMark = !!mark && pos >= mark.from && pos < mark.to;
      const edge = !mark ? Infinity : pos < mark.from ? mark.from : pos < mark.to ? mark.to : Infinity;
      const piece = text.slice(0, Math.max(1, Math.min(text.length, edge - pos)));
      if (inMark && !marked) marked = into.appendChild(el("span", mark!.cls));
      const parent = inMark ? marked! : into;
      if (cls) parent.appendChild(el("span", cls, piece));
      else parent.appendChild(document.createTextNode(piece));
      pos += piece.length;
      text = text.slice(piece.length);
    }
  };
  let tree = null;
  try {
    tree = lang && lang.parser.parse(code);
  } catch {
    /* shown plain */
  }
  if (!tree) {
    put(code, "");
    return;
  }
  highlightCode(code, tree, { style: (tags) => highlightingFor(state, tags) }, put, () => put("\n", ""));
}
/** How many places of a piece of code the language couldn't read (fewer: a better way of reading it). */
export function errorsIn(lang: Language, code: string) {
  let n = 0;
  lang.parser.parse(code).iterate({
    enter: (node) => {
      if (node.type.isError) n++;
    },
  });
  return n;
}

/** A declaration as a server writes it in a hover or for a call ("send(parcel: Parcel): number", "weight: number"):
 *  not a whole statement, so TypeScript's is read in the way that fits it best (as a function, a constant, a type,
 *  a class's member) and coloured by that. */
const WAYS: [string, string][] = [
  ["", ""],
  ["declare function ", ""],
  ["declare const ", ""],
  ["let x: ", ""],
  ["class X { ", " }"],
];
export function paintDecl(into: HTMLElement, state: EditorState, code: string, lang: Language | null, mark?: Mark) {
  if (!lang || !isTs(lang) || code.length > 4000) return paint(into, state, code, lang, 0, mark);
  let best = WAYS[0],
    least = Infinity;
  try {
    for (const w of WAYS) {
      const n = errorsIn(lang, w[0] + code + w[1]);
      if (n < least) {
        least = n;
        best = w;
      }
    }
  } catch {
    /* as it is */
  }
  paint(into, state, best[0] + code + best[1], lang, best[0].length, mark, code.length);
}

/** A block of code. */
export function codeBlock(host: MdHost, code: string, lang = ""): HTMLElement {
  const pre = el("pre", "cs-md-code"),
    c = pre.appendChild(el("code"));
  paint(c, host.state, code.replace(/\n+$/, ""), langOf(host.state, lang));
  return pre;
}

// ---- Within a line ----
const ENTITIES: Record<string, string> = {
  nbsp: "\u00a0",
  lt: "<",
  gt: ">",
  amp: "&",
  quot: '"',
  apos: "'",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  copy: "©",
};
// One thing after another, whichever comes first in the text. (The groups are numbered across the whole of it, so
// the two that look back at a group are written as text.)
const INLINE = new RegExp(
  [
    /\\([!-/:-@[-`{-~])/.source, // 1: a character kept as it is
    /(`+)([^]*?[^`])\2(?!`)/.source, // 2, 3: code
    /!?\[((?:[^[\]\\]|\\.|\[[^[\]]*\])*)\]\(\s*<?((?:[^\s()<>]|\([^\s()]*\))+)>?(?:\s+["'][^"']*["'])?\s*\)/.source, // 4, 5: a link
    /<((?:https?|mailto):[^\s<>]+)>/.source, // 6: an address in angle brackets
    /\b(https?:\/\/[^\s<>`]*[^\s<>`.,;:!?'")\]}*_])/.source, // 7: an address by itself
    String.raw`(\*\*|__)(?=\S)([^]*?\S)\8`, // 8, 9: bold
    String.raw`(?<![\w*])(\*|_)(?=[^\s*_])([^]*?[^\s*_])\10(?![\w*])`, // 10, 11: italic
    /~~(?=\S)([^]*?\S)~~/.source, // 12: struck
    /&(#\d{1,7}|#x[\da-f]{1,6}|[a-z]{2,6});/.source, // 13: a named or numbered character
    /( {2,}|\\)\n/.source, // 14: a line that ends there
    /<br\s*\/?>/.source, // the same, as HTML has it
    /<!--[^]*?-->/.source, // a note that isn't shown
  ].join("|"),
  "gi",
);

/** A link: one to the web opens in a new tab; one to a file opens it in the editor; anything else is only its words. */
function link(host: MdHost, href: string, title: string): HTMLElement {
  if (/^(https?|mailto):/i.test(href)) {
    const a = el("a", "cs-md-link");
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.title = i18n.t("codeTools:hover.openLinkTip", { href });
    return a;
  }
  if (/^file:\/\//i.test(href)) {
    const a = el("a", "cs-md-link");
    a.href = "#";
    a.title = title || i18n.t("codeTools:hover.openSourceTip");
    a.addEventListener("click", (e) => {
      e.preventDefault();
      host.openFile(href);
    });
    return a;
  }
  return el("span");
}
export function inline(host: MdHost, into: Node, text: string, depth = 0) {
  let last = 0;
  const plain = (s: string) => {
    if (s) into.appendChild(document.createTextNode(s.replace(/\s*\n\s*/g, " ")));
  };
  if (depth > 6) return plain(text);
  const re = new RegExp(INLINE.source, "gi");
  for (let m = re.exec(text); m; m = re.exec(text)) {
    plain(text.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[1] != null) plain(m[1]);
    else if (m[3] != null)
      into.appendChild(el("code", "cs-md-c", m[3].replace(/\n/g, " ").replace(/^ (.*[^ ].*) $/, "$1")));
    else if (m[5] != null) {
      if (m[0][0] === "!")
        plain(m[4]); // (a picture: its words; nothing is fetched)
      else {
        const a = into.appendChild(link(host, m[5], ""));
        inline(host, a, m[4], depth + 1);
        if (!a.textContent) a.textContent = m[5];
      }
    } else if (m[6] != null || m[7] != null) {
      const href = m[6] ?? m[7];
      into.appendChild(link(host, href, "")).textContent = href;
    } else if (m[9] != null) inline(host, into.appendChild(el("strong")), m[9], depth + 1);
    else if (m[11] != null) inline(host, into.appendChild(el("em")), m[11], depth + 1);
    else if (m[12] != null) inline(host, into.appendChild(el("s")), m[12], depth + 1);
    else if (m[13] != null) {
      const k = m[13].toLowerCase(),
        code = k[0] === "#" ? (k[1] === "x" ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10)) : 0;
      plain(code ? (code <= 0x10ffff ? String.fromCodePoint(code) : m[0]) : (ENTITIES[k] ?? m[0]));
    } else if (/^<!--/.test(m[0])) {
      /* not shown */
    } else into.appendChild(el("br"));
  }
  plain(text.slice(last));
}

// ---- Blocks ----
const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([^\s`{]*)[^`]*$/;
const HEAD = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])(\s+|$)(.*)$/;
const QUOTE = /^ {0,3}>\s?/;
const TABLE_RULE = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/;
const cells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split(/(?<!\\)\|/)
    .map((c) => c.trim().replace(/\\\|/g, "|"));

/** Markdown into elements, appended to `into`. */
export function markdown(host: MdHost, into: Node, src: string, depth = 0) {
  const lines = src.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n");
  let i = 0;
  const startsBlock = (l: string) =>
    FENCE.test(l) || HEAD.test(l) || RULE.test(l) || QUOTE.test(l) || /^\s*([-*+]|\d{1,9}[.)])\s+\S/.test(l);
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence) {
      const body: string[] = [],
        close = new RegExp(`^ {0,3}${fence[1][0]}{${fence[1].length},}\\s*$`);
      for (i++; i < lines.length && !close.test(lines[i]); i++) body.push(lines[i]);
      i++;
      into.appendChild(codeBlock(host, body.join("\n"), fence[2]));
      continue;
    }
    if (RULE.test(line)) {
      into.appendChild(el("hr", "cs-md-rule"));
      i++;
      continue;
    }
    const head = HEAD.exec(line);
    if (head) {
      inline(host, into.appendChild(el("p", "cs-md-h")), head[2]);
      i++;
      continue;
    }
    if (QUOTE.test(line) && depth < 4) {
      const body: string[] = [];
      for (; i < lines.length && lines[i].trim() && (QUOTE.test(lines[i]) || !startsBlock(lines[i])); i++)
        body.push(lines[i].replace(QUOTE, ""));
      markdown(host, into.appendChild(el("blockquote", "cs-md-quote")), body.join("\n"), depth + 1);
      continue;
    }
    const item = ITEM.exec(line);
    if (item && depth < 6) {
      // A list: every item is what follows its mark, with the lines under it that are set in further than the mark.
      const ordered = /\d/.test(item[2]),
        list = into.appendChild(el(ordered ? "ol" : "ul", "cs-md-list")),
        indent = item[1].length;
      if (ordered && parseInt(item[2], 10) !== 1) (list as HTMLOListElement).start = parseInt(item[2], 10);
      while (i < lines.length) {
        const m = ITEM.exec(lines[i]);
        if (!m || m[1].length > indent + 1 || m[1].length < indent || /\d/.test(m[2]) !== ordered) break;
        const inner = m[1].length + m[2].length + Math.min(m[3].length || 1, 4),
          body = [m[4]];
        for (i++; i < lines.length; i++) {
          const l = lines[i],
            own = /^\s*/.exec(l)![0].length;
          if (!l.trim()) {
            if (i + 1 < lines.length && lines[i + 1].trim() && /^\s*/.exec(lines[i + 1])![0].length > indent) {
              body.push("");
              continue;
            }
            break;
          }
          if (own > indent) {
            body.push(l.slice(Math.min(own, inner)));
            continue;
          }
          if (startsBlock(l)) break;
          body.push(l.trim());
        }
        const li = list.appendChild(el("li"));
        markdown(host, li, body.join("\n"), depth + 1);
        // (An item that is one paragraph is its words alone, so the list stays tight.)
        if (li.childNodes.length === 1 && li.firstChild instanceof HTMLParagraphElement)
          li.replaceChildren(...li.firstChild.childNodes);
        while (i < lines.length && !lines[i].trim() && i + 1 < lines.length && ITEM.test(lines[i + 1])) i++;
      }
      continue;
    }
    if (
      line.includes("|") &&
      i + 1 < lines.length &&
      TABLE_RULE.test(lines[i + 1]) &&
      lines[i + 1].includes("-") &&
      cells(line).length === cells(lines[i + 1]).length
    ) {
      const table = into.appendChild(el("table", "cs-md-table")),
        tr = table.appendChild(el("thead")).appendChild(el("tr")),
        n = cells(line).length;
      for (const c of cells(line)) inline(host, tr.appendChild(el("th")), c);
      const body = table.appendChild(el("tbody"));
      for (i += 2; i < lines.length && lines[i].trim() && lines[i].includes("|"); i++) {
        const row = body.appendChild(el("tr")),
          cs = cells(lines[i]);
        for (let k = 0; k < n; k++) inline(host, row.appendChild(el("td")), cs[k] || "");
      }
      continue;
    }
    // (A line's two spaces at its end are kept for `inline`: they end the line there.)
    const para = [line.trimStart()];
    for (i++; i < lines.length && lines[i].trim() && !startsBlock(lines[i]); i++) para.push(lines[i].trimStart());
    const text = para.join("\n").trimEnd();
    inline(host, into.appendChild(el("p", "cs-md-p")), text);
  }
}

/** Plain words (not Markdown), their lines kept. */
export function plainText(into: Node, text: string) {
  into.appendChild(el("p", "cs-md-p cs-md-plain", text.replace(/\s+$/, "")));
}
