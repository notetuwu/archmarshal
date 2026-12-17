// What the Drive sidebar's preview card shows of a file that isn't a picture, a video, a PDF or a font (those the page
// draws from the file itself): GET /api/drive/preview (routes.ts) answers a DrivePreview (shared/drive.ts). Everything
// is capped — a text file is read for its first 16 KB, an office file's part for its first 8 MB unpacked, a zip's
// directory for its first entries — so a preview of a huge file is as quick as of a small one. Office files and zips
// are read with the small zip reader below (node:zlib, no package): its central directory, and one entry at a time.
import fsp from "node:fs/promises";
import path from "node:path";
import zlib from "node:zlib";
import type { DrivePreview } from "../../shared/drive";

const TEXT_BYTES = 16 * 1024;
const LINES = 60;
const ROWS = 30,
  COLS = 12;
const PART_MAX = 8 * 1024 * 1024;
/** How much of an unpacked part the patterns below look at: a preview needs the beginning, and the lazy patterns must
 *  never get a crafted file large enough to keep the server busy (a guest may upload one, then preview it). */
const XML_MAX = 512 * 1024;
/** Entries of a zip's directory read at most. */
const ENTRIES_MAX = 5000;

/** Bytes that look like text: no NUL, and few control characters besides tabs and line ends. */
function looksText(b: Buffer): boolean {
  if (!b.length) return true;
  let odd = 0;
  for (const c of b) {
    if (c === 0) return false;
    if (c < 9 || (c > 13 && c < 32)) odd++;
  }
  return odd / b.length < 0.02;
}

async function head(file: string, bytes: number): Promise<{ buf: Buffer; size: number }> {
  const fh = await fsp.open(file, "r");
  try {
    const size = (await fh.stat()).size;
    const buf = Buffer.alloc(Math.min(bytes, size));
    await fh.read(buf, 0, buf.length, 0);
    return { buf, size };
  } finally {
    await fh.close();
  }
}

/** One CSV/TSV line split into its cells, quotes honoured. */
function cells(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = "",
    quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out.slice(0, COLS);
}

// ---- A small zip reader: the central directory, then one entry at a time. ----
interface ZipEntry {
  name: string;
  method: number;
  csize: number;
  usize: number;
  offset: number;
}

async function zipEntries(fh: fsp.FileHandle, size: number): Promise<{ entries: ZipEntry[]; total: number } | null> {
  const tail = Math.min(size, 65_557);
  const buf = Buffer.alloc(tail);
  await fh.read(buf, 0, tail, size - tail);
  let eocd = -1;
  for (let i = tail - 22; i >= 0; i--)
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  if (eocd < 0) return null;
  const total = buf.readUInt16LE(eocd + 10),
    cdSize = buf.readUInt32LE(eocd + 12),
    cdOff = buf.readUInt32LE(eocd + 16);
  if (cdOff + cdSize > size) return null;
  const cd = Buffer.alloc(Math.min(cdSize, 4 * 1024 * 1024));
  await fh.read(cd, 0, cd.length, cdOff);
  const entries: ZipEntry[] = [];
  for (let p = 0; p + 46 <= cd.length && entries.length < ENTRIES_MAX && cd.readUInt32LE(p) === 0x02014b50;) {
    const n = cd.readUInt16LE(p + 28),
      x = cd.readUInt16LE(p + 30),
      c = cd.readUInt16LE(p + 32);
    if (p + 46 + n > cd.length) break;
    entries.push({
      method: cd.readUInt16LE(p + 10),
      csize: cd.readUInt32LE(p + 20),
      usize: cd.readUInt32LE(p + 24),
      offset: cd.readUInt32LE(p + 42),
      name: cd.toString("utf8", p + 46, p + 46 + n),
    });
    p += 46 + n + x + c;
  }
  return { entries, total };
}

async function zipRead(fh: fsp.FileHandle, e: ZipEntry): Promise<string | null> {
  if (e.usize > PART_MAX || e.csize > PART_MAX || (e.method !== 0 && e.method !== 8)) return null;
  const lh = Buffer.alloc(30);
  await fh.read(lh, 0, 30, e.offset);
  if (lh.readUInt32LE(0) !== 0x04034b50) return null;
  const data = Buffer.alloc(e.csize);
  await fh.read(data, 0, e.csize, e.offset + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28));
  try {
    return (e.method === 8 ? zlib.inflateRawSync(data, { maxOutputLength: PART_MAX }) : data)
      .toString("utf8")
      .slice(0, XML_MAX);
  } catch {
    return null;
  }
}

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
function text(xml: string, only = "", gaps: string[] = []): string {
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
const unxml = (s: string) => text(s);

/** The elements `<tag …>…</tag>` (or `<tag …/>`) of a piece of XML, in order, at most `max`: their attributes, what's
 *  inside, and where they start. One pass forward with indexOf — never a lazy pattern over the whole text, which a
 *  crafted file (opening tags with no closing one) could make take quadratic time. A nested element of the same
 *  name ends its parent early: good enough for a preview. */
function elems(xml: string, tag: string, max: number): { attrs: string; inner: string; at: number }[] {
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
function docBlocks(xml: string, odt: boolean): { text: string; head?: boolean }[] {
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
function sheetRows(xml: string, strings: string[]): { rows: string[][]; more: boolean } {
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

const TEXT_TYPES =
  /^(txt|md|markdown|json|jsonc|csv|tsv|log|xml|yaml|yml|toml|ini|cfg|conf|env|html?|css|scss|less|js|mjs|cjs|jsx|ts|tsx|py|rb|go|rs|java|kt|c|h|cpp|hpp|cc|cs|php|sh|bash|zsh|ps1|bat|cmd|sql|lua|r|swift|dart|vue|svelte|tex|srt|vtt|gitignore|dockerfile|makefile|properties|gradle)$/;

/** The preview of one file, by its ending and, for an unknown ending, by whether its bytes look like text. */
export async function preview(file: string): Promise<DrivePreview> {
  const ext = path.extname(file).slice(1).toLowerCase() || path.basename(file).toLowerCase();
  if (["docx", "xlsx", "pptx", "odt", "zip"].includes(ext)) {
    const fh = await fsp.open(file, "r");
    try {
      const size = (await fh.stat()).size;
      const zip = await zipEntries(fh, size);
      if (!zip) return { kind: "none" };
      const find = (n: string) => zip.entries.find((e) => e.name === n);
      const read = async (n: string) => {
        const e = find(n);
        return e ? zipRead(fh, e) : null;
      };
      if (ext === "zip") {
        const shown = zip.entries
          .slice(0, 40)
          .map((e) => ({ name: e.name.replace(/\/$/, ""), dir: e.name.endsWith("/"), size: e.usize }));
        return { kind: "archive", entries: shown, total: zip.total };
      }
      if (ext === "docx" || ext === "odt") {
        const xml = await read(ext === "docx" ? "word/document.xml" : "content.xml");
        if (!xml) return { kind: "none" };
        const blocks = docBlocks(xml, ext === "odt");
        return { kind: "doc", blocks, more: blocks.length >= 40 };
      }
      if (ext === "xlsx") {
        const strings = elems((await read("xl/sharedStrings.xml")) || "", "si", 20_000).map((m) => unxml(m.inner));
        const wb = (await read("xl/workbook.xml")) || "";
        const sheet = unxml(elems(wb, "sheet", 1)[0]?.attrs.match(/\bname="([^"]*)"/)?.[1] || "") || undefined;
        const first = zip.entries
          .map((e) => e.name)
          .filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
          .sort((a, b) => parseInt(a.slice(19)) - parseInt(b.slice(19)))[0];
        const xml = first ? await read(first) : null;
        if (!xml) return { kind: "none" };
        return { kind: "table", ...sheetRows(xml, strings), sheet };
      }
      // pptx: the first slide's paragraphs, the first one its title.
      const slides = zip.entries.filter((e) => /^ppt\/slides\/slide\d+\.xml$/.test(e.name)).length;
      const xml = await read("ppt/slides/slide1.xml");
      if (!xml) return { kind: "none" };
      const paras = elems(xml, "a:p", 200)
        .map((m) => text(m.inner, "a:t"))
        .filter((s) => s.trim());
      return { kind: "slide", title: paras[0] || "", blocks: paras.slice(1, 12), slides };
    } finally {
      await fh.close();
    }
  }
  if (["mp3", "wav", "ogg", "oga", "m4a", "flac", "aac", "opus", "weba"].includes(ext)) return { kind: "audio" };
  const { buf, size } = await head(file, TEXT_BYTES);
  if (!TEXT_TYPES.test(ext) && !looksText(buf.subarray(0, 4096))) return { kind: "none" };
  if (!looksText(buf)) return { kind: "none" };
  // (A cut in the middle of a character at the end: dropped with the partial line.)
  let words = buf.toString("utf8").replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  let more = size > buf.length;
  if (more) words = words.slice(0, words.lastIndexOf("\n") + 1 || words.length);
  if (ext === "csv" || ext === "tsv") {
    const lines = words.split("\n").filter((l) => l.trim());
    const sep =
      ext === "tsv" ? "\t" : (lines[0]?.split(";").length || 0) > (lines[0]?.split(",").length || 0) ? ";" : ",";
    return { kind: "table", rows: lines.slice(0, ROWS).map((l) => cells(l, sep)), more: more || lines.length > ROWS };
  }
  const lines = words.split("\n");
  if (lines.length > LINES) {
    more = true;
    words = lines.slice(0, LINES).join("\n");
  }
  return { kind: "text", text: words, more };
}
