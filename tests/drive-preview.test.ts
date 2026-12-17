// The Drive sidebar's previews (server/drive/preview.ts): a text file's first lines, a CSV as rows, binary as none,
// and the office files and zips read with its small zip reader — a docx's paragraphs with headings, an xlsx's first
// sheet with its shared strings, a pptx's first slide, a zip's entries. The office files are made here with a small
// zip writer (stored and deflated entries both), so nothing is needed but node.
import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { preview } from "../server/drive/preview";
import { makeZip } from "./fixtures/zip";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dv-preview-"));
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const file = (name: string, body: string | Buffer) => {
  const p = path.join(dir, name);
  fs.writeFileSync(p, body);
  return p;
};

describe("drive previews", () => {
  it("shows a text file's first lines, cut at sixty", async () => {
    const r = await preview(file("long.log", Array.from({ length: 100 }, (_, i) => `line ${i}`).join("\r\n")));
    assert.equal(r.kind, "text");
    if (r.kind !== "text") return;
    assert.equal(r.text.split("\n").length, 60);
    assert.ok(r.text.startsWith("line 0\nline 1"), "line ends made plain");
    assert.equal(r.more, true);
  });

  it("reads an unknown ending as text when its bytes are, and binary as nothing", async () => {
    assert.equal((await preview(file("NOTES", "plain words\n"))).kind, "text");
    assert.deepEqual(await preview(file("blob.bin", Buffer.from([0, 1, 2, 3, 255, 0, 9]))), { kind: "none" });
  });

  it("shows a CSV as rows, quotes honoured, and a semicolon CSV too", async () => {
    const r = await preview(file("t.csv", 'name,note\nAnn,"says ""hi"", twice"\n'));
    assert.deepEqual(r, {
      kind: "table",
      rows: [
        ["name", "note"],
        ["Ann", 'says "hi", twice'],
      ],
      more: false,
    });
    const s = await preview(file("s.csv", "a;b\n1;2\n"));
    assert.deepEqual(s.kind === "table" && s.rows, [
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  it("reads a docx's paragraphs, headings marked", async () => {
    const xml = `<w:document><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Plan</w:t></w:r></w:p><w:p><w:r><w:t xml:space="preserve">First </w:t></w:r><w:r><w:t>step &amp; more</w:t></w:r></w:p><w:p></w:p></w:body></w:document>`;
    const r = await preview(
      file("plan.docx", makeZip({ "[Content_Types].xml": "<Types/>", "word/document.xml": xml })),
    );
    assert.deepEqual(r, {
      kind: "doc",
      blocks: [{ text: "Plan", head: true }, { text: "First step & more" }],
      more: false,
    });
  });

  it("reads an xlsx's first sheet with its shared strings", async () => {
    const r = await preview(
      file(
        "book.xlsx",
        makeZip({
          "xl/workbook.xml": `<workbook><sheets><sheet name="Budget" sheetId="1"/></sheets></workbook>`,
          "xl/sharedStrings.xml": `<sst><si><t>Item</t></si><si><t>Rent</t></si></sst>`,
          "xl/worksheets/sheet1.xml": `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>Cost</t></is></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="C2"><v>900</v></c></row></sheetData></worksheet>`,
        }),
      ),
    );
    assert.deepEqual(r, {
      kind: "table",
      rows: [
        ["Item", "", "Cost"],
        ["Rent", "", "900"],
      ],
      more: false,
      sheet: "Budget",
    });
  });

  it("reads a pptx's first slide and counts the slides", async () => {
    const slide = (title: string) =>
      `<p:sld><a:p><a:r><a:t>${title}</a:t></a:r></a:p><a:p><a:r><a:t>Point one</a:t></a:r></a:p></p:sld>`;
    const r = await preview(
      file("deck.pptx", makeZip({ "ppt/slides/slide1.xml": slide("Welcome"), "ppt/slides/slide2.xml": slide("Next") })),
    );
    assert.deepEqual(r, { kind: "slide", title: "Welcome", blocks: ["Point one"], slides: 2 });
  });

  it("lists a zip's entries, and a broken one is nothing", async () => {
    const r = await preview(file("a.zip", makeZip({ "docs/": "", "docs/readme.txt": "hello" })));
    assert.deepEqual(r, {
      kind: "archive",
      entries: [
        { name: "docs", dir: true, size: 0 },
        { name: "docs/readme.txt", dir: false, size: 5 },
      ],
      total: 2,
    });
    assert.deepEqual(await preview(file("bad.zip", "not a zip at all")), { kind: "none" });
  });
});
