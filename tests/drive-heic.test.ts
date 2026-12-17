// iPhone pictures in Drive (server/drive/pictures.ts, thumb.ts): a HEIC file gets a thumbnail and a full-size JPEG for the
// viewer, made in a process of its own; a broken one gets neither and doesn't stop the next; the original is untouched.
// tests/fixtures/example.heic is libheif's own example picture (1280×854).
// Run: npx tsx --test tests/drive-heic.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import sharp from "sharp";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "drive-heic-")),
  data = fs.mkdtempSync(path.join(os.tmpdir(), "drive-heic-data-"));
process.env.PORTAL_DATA = data; // (Set before anything reads it.)
let thumbnail: typeof import("../server/drive/thumb").thumbnail;
before(async () => {
  ({ thumbnail } = await import("../server/drive/thumb"));
});
const cache = path.join(root, ".cache");
fs.copyFileSync(path.join(import.meta.dirname, "fixtures", "example.heic"), path.join(root, "IMG_0001.HEIC"));
fs.writeFileSync(path.join(root, "broken.heic"), "not a picture at all");
after(async () => {
  await (await import("../server/drive/pictures")).stopPictures();
  for (const d of [root, data]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe("HEIC pictures", () => {
  it("get a square thumbnail", async () => {
    const hit = await thumbnail(root, cache, "IMG_0001.HEIC");
    assert.ok(hit && fs.existsSync(hit));
    const m = await sharp(hit!).metadata();
    assert.equal(m.format, "jpeg");
    assert.equal(m.width, 360);
    assert.equal(m.height, 360);
  });

  it("get a full-size JPEG for the viewer, never larger than the picture", async () => {
    const hit = await thumbnail(root, cache, "IMG_0001.HEIC", true);
    const m = await sharp(hit!).metadata();
    assert.equal(m.format, "jpeg");
    assert.equal(m.width, 1280);
    assert.equal(m.height, 854);
    assert.equal(await thumbnail(root, cache, "IMG_0001.HEIC", true), hit, "cached");
  });

  it("asked for many at once, each is made once", async () => {
    fs.rmSync(cache, { recursive: true, force: true });
    const all = await Promise.all(Array.from({ length: 5 }, () => thumbnail(root, cache, "IMG_0001.HEIC")));
    assert.ok(all.every((x) => x === all[0] && x));
  });

  it("a broken one gets nothing, and the next still works; the original stays", async () => {
    assert.equal(await thumbnail(root, cache, "broken.heic"), null);
    fs.rmSync(cache, { recursive: true, force: true });
    assert.ok(await thumbnail(root, cache, "IMG_0001.HEIC"));
    assert.equal(
      fs.statSync(path.join(root, "IMG_0001.HEIC")).size,
      fs.statSync(path.join(import.meta.dirname, "fixtures", "example.heic")).size,
    );
  });

  it("only HEIC is made whole: other pictures the browser shows itself", async () => {
    await sharp({ create: { width: 10, height: 10, channels: 3, background: "#f00" } })
      .png()
      .toFile(path.join(root, "a.png"));
    assert.equal(await thumbnail(root, cache, "a.png", true), null);
    assert.ok(await thumbnail(root, cache, "a.png"));
  });
});
