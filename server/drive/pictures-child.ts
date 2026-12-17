// The process that reads pictures (pictures.ts starts it, locked: server/locked.ts). It's handed a picture's bytes and
// answers with a JPEG; it opens no file of anyone's. Guests may have uploaded what it reads, and what reads it (libvips,
// libheif) are large programs in which mistakes are found now and then: that's why it's kept apart.
import sharp from "sharp";

// Only the pictures there are thumbnails of may be read, whatever a file is called: sharp goes by what's in it. An SVG
// named photo.jpg was drawn, and an SVG may show other files: a guest who may upload could so see into a folder closed to
// them, or keep the computer busy for as long as they liked (found 2026-12-15). Never let SVG in again.
sharp.block({ operation: ["VipsForeignLoad"] });
sharp.unblock({
  operation: [
    "VipsForeignLoadJpeg",
    "VipsForeignLoadPng",
    "VipsForeignLoadWebp",
    "VipsForeignLoadHeif",
    "VipsForeignLoadNsgif",
    "VipsForeignLoadTiff",
  ],
});
sharp.cache(false);

/** One picture to draw. `square`: a thumbnail, cut to a square of `side`; else the whole picture, `side` on its longer
 *  side at most. `pixels`: a picture of more than this isn't unpacked (a small file can claim to be a huge one).
 *  `webp`: a WebP (which keeps see-through parts) in place of a JPEG (the wallpaper, server/http/wallpaper.ts). */
export interface Job {
  id: number;
  bytes: Uint8Array;
  heic: boolean;
  side: number;
  square: boolean;
  pixels: number;
  seconds: number;
  webp?: boolean;
}

async function draw({ bytes, heic, side, square, pixels, seconds, webp }: Job): Promise<Buffer> {
  const size = { fit: square ? ("cover" as const) : ("inside" as const), withoutEnlargement: true },
    quality = square ? 82 : 88;
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (!heic) {
    const img = sharp(buffer, { animated: false, limitInputPixels: pixels }).rotate().resize(side, side, size);
    return (webp ? img.webp({ quality: 82 }) : img.jpeg({ quality })).timeout({ seconds }).toBuffer();
  }
  // (Neither sharp's own build, which reads AVIF only of that family, nor the browser can show HEIC: libheif, compiled to
  // WebAssembly.)
  const decode = require("heic-decode"),
    all = await decode.all({ buffer });
  let img: { width: number; height: number; data: Uint8ClampedArray };
  try {
    if (!(all[0].width * all[0].height <= pixels)) throw new Error("That picture is too large to show.");
    img = await all[0].decode();
  } finally {
    all.dispose();
  }
  const raw = Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength);
  return sharp(raw, { raw: { width: img.width, height: img.height, channels: 4 } })
    .resize(side, side, size)
    .jpeg({ quality })
    .toBuffer();
}

process.on("message", (job: Job) => {
  draw(job).then(
    (jpeg) => process.send!({ id: job.id, jpeg }),
    (e) => process.send!({ id: job.id, error: String((e as Error)?.message || e).slice(0, 300) }),
  );
});
process.on("disconnect", () => process.exit(0));
