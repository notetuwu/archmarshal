// What the Drive does with files, on throwaway folders only: listing, upload, rename, move, delete into .trash,
// and the attempts to break out that must all be refused.
import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { after, before, describe, it } from "node:test";
import { list, mkdir, move, rename, saveUpload, trash, writeText } from "../server/drive/files";
import { PathError } from "../server/drive/safe";

let root = "",
  outside = "";
const put = (rel: string, content = "x") => {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
  return p;
};
const streamOf = (text: string) => Readable.from([Buffer.from(text)]);

before(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "drive-files-"));
  outside = fs.mkdtempSync(path.join(os.tmpdir(), "drive-out-"));
  put("alpha.txt", "a");
  put("beta.txt", "bb");
  put("notes.md", "# n");
  put("sub/gamma.txt", "ggg");
  put("sub/deep/delta.txt", "d");
});
after(() => {
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(outside, { recursive: true, force: true });
});

describe("list", () => {
  it("lists a folder, folders first, and hides .trash", async () => {
    const top = await list(root, "");
    assert.deepEqual(
      top.map((e) => e.name),
      ["sub", "alpha.txt", "beta.txt", "notes.md"],
    );
    assert.equal(top[0].dir, true);
    assert.ok(
      top.every((e) => e.ctime > 0),
      "every entry carries its created date",
    );
    await mkdir(root, "", ".trash");
    put(".trash/old.txt", "");
    const again = await list(root, "");
    assert.ok(!again.some((e) => e.name === ".trash"));
  });
  it("sorts by name, date and size", async () => {
    const byName = await list(root, "", { sort: "name" });
    assert.deepEqual(
      byName.filter((e) => !e.dir).map((e) => e.name),
      ["alpha.txt", "beta.txt", "notes.md"],
    );
    const bySize = await list(root, "", { sort: "size", dir: "desc" });
    assert.equal(bySize.filter((e) => !e.dir)[0].name, "notes.md"); // "# n" is the biggest of the three
    assert.ok(bySize.find((e) => e.name === "notes.md")!.size > bySize.find((e) => e.name === "alpha.txt")!.size);
    const byDate = await list(root, "", { sort: "date" });
    assert.ok(byDate.length === 4); // the three files and the sub folder
  });
  it("says whether a folder holds anything", async () => {
    await mkdir(root, "", "empty-here");
    const top = await list(root, "");
    assert.equal(top.find((e) => e.name === "sub")!.hasKids, true);
    assert.equal(top.find((e) => e.name === "empty-here")!.hasKids, false);
    assert.equal(top.find((e) => e.name === "beta.txt")!.hasKids, false);
  });
  it("searches within the folder only", async () => {
    const found = await list(root, "", { q: "BETA" });
    assert.deepEqual(
      found.map((e) => e.name),
      ["beta.txt"],
    );
    const none = await list(root, "", { q: "gamma" }); // in sub/, not in this folder
    assert.deepEqual(none, []);
    const inSub = await list(root, "sub", { q: "gam" });
    assert.deepEqual(
      inSub.map((e) => e.name),
      ["gamma.txt"],
    );
  });
});

describe("upload", () => {
  it("writes a file, streaming, into the folder", async () => {
    const r = await saveUpload(root, "sub", "up.txt", streamOf("hello"));
    assert.equal(r.name, "up.txt");
    assert.equal(r.size, 5);
    assert.equal(await fsp.readFile(path.join(root, "sub", "up.txt"), "utf8"), "hello");
  });
  it("names a taken name with (2)", async () => {
    const r = await saveUpload(root, "sub", "up.txt", streamOf("again"));
    assert.equal(r.name, "up (2).txt");
  });
  it("refuses names that are paths", async () => {
    for (const bad of ["../evil.txt", "..\\evil.txt", "sub/evil.txt", "%2e%2e/evil.txt", "C:\\evil.txt"]) {
      await assert.rejects(() => saveUpload(root, "", bad, streamOf("x")), PathError, `should refuse ${bad}`);
    }
    assert.ok(!fs.existsSync(path.join(outside, "evil.txt")));
  });
});

describe("mkdir and rename", () => {
  it("makes a folder", async () => {
    await mkdir(root, "", "photos 2026");
    assert.ok(fs.statSync(path.join(root, "photos 2026")).isDirectory());
  });
  it("refuses a folder name that is a path", async () => {
    await assert.rejects(() => mkdir(root, "", "../x"), PathError);
    await assert.rejects(() => mkdir(root, "", "a/b"), PathError);
  });
  it("renames", async () => {
    await rename(root, "", "alpha.txt", "first.txt");
    assert.ok(fs.existsSync(path.join(root, "first.txt")));
    assert.ok(!fs.existsSync(path.join(root, "alpha.txt")));
  });
  it("refuses a taken name and a path as the new name", async () => {
    await assert.rejects(() => rename(root, "", "beta.txt", "notes.md"), /already/i);
    await assert.rejects(() => rename(root, "", "beta.txt", "../x"), PathError);
  });
});

describe("move", () => {
  it("moves into a folder, keeping the name", async () => {
    await move(root, "", ["notes.md"], "sub");
    assert.ok(fs.existsSync(path.join(root, "sub", "notes.md")));
    assert.ok(!fs.existsSync(path.join(root, "notes.md")));
  });
  it("gives a moved file a free name when one is taken", async () => {
    put("sub/notes.md", "other");
    put("dup.txt", "one");
    put("sub/dup.txt", "two");
    await move(root, "", ["dup.txt"], "sub");
    assert.ok(fs.existsSync(path.join(root, "sub", "dup (2).txt")));
  });
  it("refuses to move outside", async () => {
    await assert.rejects(() => move(root, "", ["first.txt"], "../outside"), PathError);
    await assert.rejects(() => move(root, "", ["../outside/x"], "sub"), PathError);
  });
});

describe("delete into .trash", () => {
  it("moves things there, never removes them", async () => {
    put("gone.txt", "keep me");
    const done = await trash(root, ["gone.txt"]);
    assert.deepEqual(done, ["gone.txt"]);
    assert.ok(!fs.existsSync(path.join(root, "gone.txt")));
    const trashDir = path.join(root, ".trash");
    const inside = await fsp.readdir(trashDir);
    assert.ok(
      inside.some((n) => n.endsWith("gone.txt")),
      `trash holds ${inside.join(", ")}`,
    );
    const moved = inside.find((n) => n.endsWith("gone.txt"))!;
    assert.equal(await fsp.readFile(path.join(trashDir, moved), "utf8"), "keep me");
  });
  it("trashes a folder inside the drive", async () => {
    put("nest/deep.txt", "x");
    const done = await trash(root, ["nest"]);
    assert.deepEqual(done, ["nest"]);
    assert.ok(!fs.existsSync(path.join(root, "nest")));
  });
  it("refuses to trash a path", async () => {
    await assert.rejects(() => trash(root, ["../outside"]), PathError);
  });
});

describe("writeText", () => {
  it("makes a new file under a free name", async () => {
    const r = await writeText(root, "sub", "note.txt", "hello", true);
    assert.equal(r, "note.txt");
    assert.equal(await fsp.readFile(path.join(root, "sub", "note.txt"), "utf8"), "hello");
    const again = await writeText(root, "sub", "note.txt", "more", true);
    assert.equal(again, "note (2).txt");
  });
  it("replaces the text of a file that is there, and refuses a missing one or a path", async () => {
    put("ed.txt", "old");
    await writeText(root, "", "ed.txt", "new", false);
    assert.equal(await fsp.readFile(path.join(root, "ed.txt"), "utf8"), "new");
    await assert.rejects(() => writeText(root, "", "nope.txt", "x", false), PathError);
    await assert.rejects(() => writeText(root, "", "../x.txt", "x", true), PathError);
  });
});

describe("links pointing outside", () => {
  it("refuses everything through a junction", async (t) => {
    const link = path.join(root, "outlink");
    try {
      fs.symlinkSync(outside, link, process.platform === "win32" ? "junction" : "dir");
    } catch {
      t.skip("can't make links here");
      return;
    }
    await assert.rejects(() => list(root, "outlink"), PathError);
    await assert.rejects(() => saveUpload(root, "outlink", "x.txt", streamOf("x")), PathError);
    await assert.rejects(() => mkdir(root, "outlink", "x"), PathError);
    assert.ok(!fs.existsSync(path.join(outside, "x.txt")));
    fs.rmSync(link, { force: true });
  });
});
