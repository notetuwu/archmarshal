// A hover as the language server answers it, taken apart: the code it begins with (what the name is), the doc
// comment, and the comment's tags (@param, @returns…).
import type * as lsp from "vscode-languageserver-protocol";

/** A hover as TypeScript 7 answers it: whether it can write the types in it out further (VS Code's +). */
export type Hover = lsp.Hover & { canIncreaseVerbosity?: boolean };

export interface Parts {
  code: { text: string; lang: string }[];
  doc: string;
  tags: { tag: string; name: string; text: string }[];
  plain: boolean;
}
const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([^\s`{]*)[^`]*$/;

export function partsOf(c: lsp.Hover["contents"]): Parts {
  const out: Parts = { code: [], doc: "", tags: [], plain: false };
  const docs: string[] = [];
  for (const one of Array.isArray(c) ? c : [c]) {
    if (typeof one === "string") docs.push(one);
    else if ("language" in one) out.code.push({ text: one.value, lang: one.language });
    else if (one.kind === "plaintext") {
      out.plain = true;
      docs.push(one.value);
    } else docs.push(one.value);
  }
  const lines = docs.join("\n\n").replace(/\r\n?/g, "\n").split("\n");
  if (out.plain) {
    out.doc = lines.join("\n").trim();
    return out;
  }
  // The blocks of code it begins with are what the name is (a server may give the module first, then the declaration).
  let i = 0;
  for (;;) {
    while (i < lines.length && !lines[i].trim()) i++;
    const open = i < lines.length ? FENCE.exec(lines[i]) : null;
    if (!open) break;
    const close = new RegExp(`^ {0,3}${open[1][0]}{${open[1].length},}\\s*$`),
      body: string[] = [];
    for (i++; i < lines.length && !close.test(lines[i]); i++) body.push(lines[i]);
    i++;
    if (body.join("").trim()) out.code.push({ text: body.join("\n").replace(/\s+$/, ""), lang: open[2] });
  }
  // (A rule a server draws between the declaration and the comment: the box has its own line there.)
  while (i < lines.length && (!lines[i].trim() || /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/.test(lines[i]))) i++;
  // The comment, then its tags: each begins a paragraph with "*@name*" and runs to the next (code blocks left whole).
  const doc: string[] = [];
  let tag: Parts["tags"][number] | null = null,
    fence: RegExp | null = null;
  for (; i < lines.length; i++) {
    const l = lines[i];
    if (fence) {
      if (fence.test(l)) fence = null;
    } else {
      const f = FENCE.exec(l),
        t = f ? null : /^\*@([\w-]+)\*(?: `([^`]+)`)?(?:\s+[—–-]\s?|\s+|$)(.*)$/.exec(l);
      if (f) fence = new RegExp(`^ {0,3}${f[1][0]}{${f[1].length},}\\s*$`);
      else if (t) {
        out.tags.push((tag = { tag: t[1], name: t[2] || "", text: t[3] }));
        continue;
      }
    }
    if (tag) tag.text += `\n${l}`;
    else doc.push(l);
  }
  out.doc = doc.join("\n").trim();
  return out;
}
