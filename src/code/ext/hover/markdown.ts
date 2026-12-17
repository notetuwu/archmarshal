// Markdown as a language server writes it (a doc comment, a docstring), made into elements for the hover and the
// parameters' box: paragraphs, lists, code (fenced, coloured as the editor colours it), headings, quotes, tables,
// rules, and in a line: `code`, bold, italic, struck, links. It builds elements and text only (never HTML from the
// text), so whatever a package wrote in its comments can't put anything of its own into the page: HTML tags show as
// what was typed. Small on purpose: this is what doc comments use, not all of Markdown.
import { el } from "./dom";
import { codeBlock, type MdHost } from "./md-code";
import { inline } from "./md-inline";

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
