// The text of an office file's XML, read in one pass forward (never a pattern that can be made to take minutes):
// a document's paragraphs and a sheet's rows.
import { COLS, ROWS } from "./text";
const entities = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d{1,7});/g, (_, n) => (+n <= 0x10ffff ? String.fromCodePoint(+n) : ""))
    .replace(/&amp;/g, "&");
/** The text of a piece of XML, in one pass forward (as elems below, and for the same reason: a pattern that looks for
 *  a tag's ">" from every "<" took over a minute on a crafted file of 790 bytes). `only`: just what's inside this
 *  element (the runs of a paragraph); `gaps`: tags that stand for a space. */
export function text(xml: string, only = "", gaps: string[] = []): string {
  let out = "",
    i = 0,
    inside = !only;
  while (i < xml.length) {
    const lt = xml.indexOf("<", i);
    if (inside) out += xml.slice(i, lt < 0 ? xml.length : lt);
    if (lt < 0) break;
    const gt = xml.indexOf(">", lt);
    if (gt < 0) break;
    const name = xml.slice(lt + 1, Math.min(gt, lt + 40)).match(/^\/?[\w:.-]+/)?.[0] || "";
    if (gaps.includes(name)) out += " ";
    if (only) inside = name === only && xml[gt - 1] !== "/";
    i = gt + 1;
  }
  return entities(out);
}
export const unxml = (s: string) => text(s);

/** The elements `<tag …>…</tag>` (or `<tag …/>`) of a piece of XML, in order, at most `max`: their attributes, what's
 *  inside, and where they start. One pass forward with indexOf — never a lazy pattern over the whole text, which a
 *  crafted file (opening tags with no closing one) could make take quadratic time. A nested element of the same
 *  name ends its parent early: good enough for a preview. */
export function elems(xml: string, tag: string, max: number): { attrs: string; inner: string; at: number }[] {
  const out: { attrs: string; inner: string; at: number }[] = [];
  const open = `<${tag}`,
    close = `</${tag}>`;
  let i = 0;
  while (out.length < max) {
    const at = xml.indexOf(open, i);
    if (at < 0) break;
    const after = xml[at + open.length];
    if (after !== ">" && after !== "/" && !/\s/.test(after || "")) {
      i = at + 1;
      continue;
    } // (a longer name: <w:pPr for w:p)
    const gt = xml.indexOf(">", at);
    if (gt < 0) break;
    if (xml[gt - 1] === "/") {
      out.push({ attrs: xml.slice(at + open.length, gt - 1), inner: "", at });
      i = gt + 1;
      continue;
    }
    const end = xml.indexOf(close, gt);
    if (end < 0) break;
    out.push({ attrs: xml.slice(at + open.length, gt), inner: xml.slice(gt + 1, end), at });
    i = end + close.length;
  }
  return out;
}

/** A docx's paragraphs (word/document.xml) or an odt's (content.xml), headings marked. */
export function docBlocks(xml: string, odt: boolean): { text: string; head?: boolean }[] {
  const out: { text: string; head?: boolean }[] = [];
  const found = odt
    ? [
        ...elems(xml, "text:p", 400).map((e) => ({ ...e, h: false })),
        ...elems(xml, "text:h", 400).map((e) => ({ ...e, h: true })),
      ].sort((a, b) => a.at - b.at)
    : elems(xml, "w:p", 400).map((e) => ({ ...e, h: false }));
  for (const m of found) {
    if (out.length >= 40) break;
    const inner = m.inner;
    const words = (
      odt ? text(inner, "", ["text:tab", "text:s", "text:line-break"]) : text(inner, "w:t", ["w:tab"])
    ).trim();
    if (!words) continue;
    const head = odt ? m.h : /<w:pStyle w:val="(Heading|Title|berschrift)/i.test(inner);
    out.push(head ? { text: words, head } : { text: words });
  }
  return out;
}

/** An xlsx's first sheet as rows of cells (shared strings resolved). */
export function sheetRows(xml: string, strings: string[]): { rows: string[][]; more: boolean } {
  const rows: string[][] = [];
  let more = false;
  for (const m of elems(xml, "row", ROWS * 4)) {
    if (rows.length >= ROWS) {
      more = true;
      break;
    }
    const row: string[] = [];
    for (const e of elems(m.inner, "c", 200)) {
      const c = [e.attrs, e.attrs, e.inner] as const;
      const ref = c[1].match(/\br="([A-Z]{1,3})\d+"/)?.[1] || "";
      const col = ref ? [...ref].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 : row.length;
      if (col >= COLS) continue;
      const type = c[1].match(/\bt="(\w+)"/)?.[1];
      const v = elems(c[2], "v", 1)[0]?.inner;
      const val =
        type === "s"
          ? (strings[Number(v)] ?? "")
          : type === "inlineStr"
            ? unxml(elems(c[2], "is", 1)[0]?.inner || "")
            : unxml(v || "");
      while (row.length < col) row.push("");
      row[col] = val;
    }
    if (row.some((x) => x)) rows.push(row);
  }
  return { rows, more };
}
