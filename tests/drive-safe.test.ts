// Keeping the browser's paths inside the Drive folder — the security of the whole app. Throwaway folders only.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { PathError, resolve, resolveDir, segments, uniqueName } from "../server/drive/safe";

let root = "",
  outside = "";
before(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "drive-safe-"));
  outside = fs.mkdtempSync(path.join(os.tmpdir(), "drive-outside-"));
  fs.mkdirSync(path.join(root, "inner"));
  fs.writeFileSync(path.join(root, "a.txt"), "hi");
});
after(() => {
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(outside, { recursive: true, force: true });
});

describe("segments", () => {
  it("takes plain relative paths", () => {
    assert.deepEqual(segments(""), []);
    assert.deepEqual(segments("a"), ["a"]);
    assert.deepEqual(segments("a/b/c"), ["a", "b", "c"]);
    assert.deepEqual(segments("./a//b/"), ["a", "b"]);
  });
  it("refuses .. in every spelling", () => {
    for (const bad of [
      "..",
      "../x",
      "a/..",
      "a/../b",
      "..\\..\\windows",
      "a\\..\\b",
      "%2e%2e",
      "%2e%2e/x",
      "%252e%252e",
      "..%2ff",
      "a/..%2fb",
      "..%5C..%5Cx",
    ]) {
      assert.throws(() => segments(bad), PathError, `should refuse ${bad}`);
    }
  });
  it("refuses absolute paths, drive letters and UNC", () => {
    for (const bad of ["/etc/passwd", "\\windows\\system32", "C:\\Users", "C:windows", "\\\\server\\share", "/"]) {
      assert.throws(() => segments(bad), PathError, `should refuse ${bad}`);
    }
  });
  it("refuses null bytes and names Windows can't hold", () => {
    for (const bad of ["a\0b", "a:b", "a|b", "a\nb"]) {
      assert.throws(() => segments(bad), PathError, `should refuse ${bad}`);
    }
  });
});

describe("resolve", () => {
  it("stays inside the folder", () => {
    assert.equal(resolve(root, "a.txt"), path.join(root, "a.txt"));
    assert.equal(resolve(root, "inner/new.txt"), path.join(root, "inner", "new.txt"));
    assert.equal(resolve(root, ""), path.resolve(root));
    assert.throws(() => resolve(root, ".."), PathError);
  });
  it("refuses to walk out, however it is asked", () => {
    for (const bad of ["../outside", "..\\outside", "inner/../../outside", "%2e%2e/outside", "%252e%252e/outside"]) {
      assert.throws(() => resolve(root, bad), PathError, `should refuse ${bad}`);
    }
    assert.throws(() => resolve(root, path.join(outside, "x")), PathError);
  });
  it("refuses a junction pointing outside", (t) => {
    const link = path.join(root, "link");
    try {
      fs.symlinkSync(outside, link, process.platform === "win32" ? "junction" : "dir");
    } catch {
      t.skip("can't make links here");
      return;
    }
    assert.throws(() => resolve(root, "link/secret.txt"), PathError, "a junction out is refused");
    assert.throws(() => resolveDir(root, "link"), PathError, "a junction folder is refused");
    fs.rmSync(link, { force: true });
  });
  it("refuses a link to a file outside", (t) => {
    const secret = path.join(outside, "secret.txt");
    fs.writeFileSync(secret, "secret");
    const link = path.join(root, "secret.txt");
    try {
      fs.symlinkSync(secret, link);
    } catch {
      t.skip("can't make links here");
      return;
    }
    assert.throws(() => resolve(root, "secret.txt"), PathError);
    fs.rmSync(link, { force: true });
  });
});

describe("uniqueName", () => {
  it("finds a free name", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "drive-uniq-"));
    assert.equal(uniqueName(dir, "new.txt"), "new.txt");
    fs.writeFileSync(path.join(dir, "a.txt"), "");
    assert.equal(uniqueName(dir, "a.txt"), "a (2).txt");
    fs.writeFileSync(path.join(dir, "a (2).txt"), "");
    assert.equal(uniqueName(dir, "a.txt"), "a (3).txt");
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe("a whole disk as the drive", () => {
  it("lets paths inside the disk's root through", (t) => {
    if (process.platform !== "win32") return t.skip("Windows disks");
    const disk = path.parse(os.tmpdir()).root; // "C:\\"
    const inside = path.relative(disk, os.tmpdir()).split(path.sep).join("/");
    assert.equal(resolve(disk, inside).toLowerCase(), os.tmpdir().toLowerCase());
    assert.throws(() => resolve(disk, "../x"), PathError);
  });
});
