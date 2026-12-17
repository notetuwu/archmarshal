// The preview of one file, by its ending: an office file's or a zip's contents, a sound, a text or a table.
import fsp from "node:fs/promises";
import path from "node:path";
import type { DrivePreview } from "../../../shared/drive";
import { cells, head, LINES, looksText, ROWS, TEXT_BYTES } from "./text";
import { zipEntries, zipRead } from "./zip";
import { docBlocks, elems, sheetRows, text, unxml } from "./xml";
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
