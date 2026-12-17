// The picture behind the portal as it's sent (server/http/wallpaper.ts): a large one goes as a smaller WebP, made once
// and kept beside it, made again when the picture changes; a small one and a GIF go as they are; the picture itself is
// never changed.
// Run: npx tsx --test tests/wallpaper.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import sharp from "sharp";

const data = fs.mkdtempSync(path.join(os.tmpdir(), "wallpaper-data-"));
process.env.PORTAL_DATA = data; // (Set before anything reads it.)
let wallpaperFile: typeof import("../server/http/wallpaper").wallpaperFile;
before(async () => {
  ({ wallpaperFile } = await import("../server/http/wallpaper"));
});
after(async () => {
  await (await import("../server/drive/pictures")).stopPictures();
  fs.rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

/** A noisy PNG (noise doesn't pack small, so it's large), with a see-through corner. */
async function noisy(width: number, height: number): Promise<Buffer> {
  const px = Buffer.alloc(width * height * 4);
  for (let i = 0; i < px.length; i++) px[i] = Math.random() * 256;
  for (let i = 3; i < px.length; i += 4) px[i] = i < 4000 ? 0 : 255;
  return sharp(px, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
}

describe("the wallpaper as sent", () => {
  it("goes as a smaller WebP of at most 2560 pixels, the picture left as it was", async () => {
    const png = await noisy(3000, 1200),
      file = path.join(data, "wallpaper-light.png");
    fs.writeFileSync(file, png);
    const got = await wallpaperFile("light", "png");
    assert.equal(got?.type, "image/webp");
    assert.ok(got!.size < png.length);
    const m = await sharp(fs.readFileSync(got!.file)).metadata();
    assert.equal(m.format, "webp");
    assert.equal(m.width, 2560);
    assert.equal(m.hasAlpha, true);
    assert.deepEqual(fs.readFileSync(file), png);
  });

  it("is made once, and again when the picture is newer", async () => {
    const first = await wallpaperFile("light", "png"),
      made = fs.statSync(first!.file).mtimeMs;
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(fs.statSync((await wallpaperFile("light", "png"))!.file).mtimeMs, made);
    fs.writeFileSync(path.join(data, "wallpaper-light.png"), await noisy(1000, 800));
    const again = await wallpaperFile("light", "png");
    assert.equal((await sharp(fs.readFileSync(again!.file)).metadata()).width, 1000);
  });

  it("leaves a small picture and a GIF as they are, and finds none that isn't there", async () => {
    const small = await sharp({ create: { width: 64, height: 64, channels: 3, background: "#336699" } })
      .jpeg()
      .toBuffer();
    fs.writeFileSync(path.join(data, "wallpaper-dark.jpg"), small);
    const got = await wallpaperFile("dark", "jpg");
    assert.equal(got?.type, "image/jpeg");
    assert.equal(got?.file, path.join(data, "wallpaper-dark.jpg"));
    fs.writeFileSync(path.join(data, "wallpaper-dark.gif"), Buffer.alloc(500_000, 1));
    assert.equal((await wallpaperFile("dark", "gif"))?.type, "image/gif");
    assert.equal(await wallpaperFile("dark", "webp"), null);
  });
});
