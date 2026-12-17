// Draws the app icon from the mark (public/archmarshal-mark.svg: the crossed swords) on transparent, and
// writes packaging/icon.png and packaging/icon.ico, for the installers. Run once after changing the mark:
//   node scripts/make-icon.mjs
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const ROOT = path.resolve(import.meta.dirname, "..");
const FRONT = [0xff, 0x5c, 0x74],
  BACK_LIT = [0xc2, 0x30, 0x4b],
  BACK = [0x9a, 0x22, 0x39];
// A sword in its own coordinates (the mark's): the blade, the guard, the grip.
const BLADE = [
  [16, 0],
  [18.5, 4.6],
  [18.3, 18],
  [13.7, 18],
  [13.5, 4.6],
];
const GUARD = [9.5, 17.8, 13, 3, 1.5],
  GRIP = [14.6, 20.4, 2.8, 5.6, 1.4];
// The mark fills the icon, centred (its own square is 32 units; it spans about y 0..27).
const SCALE = 1.12,
  SHIFT_Y = 2.6;

/** A point of the mark into a sword's own coordinates (translate(16 13.8) scale(1.02) rotate(deg) translate(-16 -10)). */
const local = (x, y, deg) => {
  const a = (-deg * Math.PI) / 180,
    u = (x - 16) / 1.02,
    v = (y - 13.8) / 1.02;
  return [u * Math.cos(a) - v * Math.sin(a) + 16, u * Math.sin(a) + v * Math.cos(a) + 10];
};
const inRound = (x, y, [rx, ry, w, h, r]) => {
  const dx = Math.max(rx + r - x, x - (rx + w - r), 0),
    dy = Math.max(ry + r - y, y - (ry + h - r), 0);
  return Math.hypot(dx, dy) <= r;
};
const toPolygon = (x, y, poly) =>
  Math.min(
    ...poly.map(([ax, ay], i) => {
      const [bx, by] = poly[(i + 1) % poly.length];
      return toSegment(x, y, ax, ay, bx, by);
    }),
  );

const inPolygon = (x, y, poly) => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i],
      [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const toSegment = (x, y, ax, ay, bx, by) => {
  const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
  return Math.hypot(x - (ax + t * (bx - ax)), y - (ay + t * (by - ay)));
};

/** Colour at a point of the 32-unit square, or null for transparent. */
function shade(x, y) {
  const mx = (x - 16) / SCALE + 16,
    my = (y - 16) / SCALE + 16 - 2 + SHIFT_Y;
  // The front sword (turned 40°), flat.
  const [fx, fy] = local(mx, my, 40);
  if (inPolygon(fx, fy, BLADE) || inRound(fx, fy, GUARD) || inRound(fx, fy, GRIP)) return FRONT;
  // The one behind (turned −40°), with a gap cut around the front blade; its blade lit on one side of the ridge.
  if (toPolygon(fx, fy, BLADE) <= 1) return null;
  const [bx, by] = local(mx, my, -40);
  if (inPolygon(bx, by, BLADE)) return bx < 16 ? BACK_LIT : BACK;
  if (inRound(bx, by, GUARD) || inRound(bx, by, GRIP)) return BACK;
  return null;
}

/** RGBA pixels at a size, with 4x4 supersampling for smooth edges. */
function draw(size) {
  const px = Buffer.alloc(size * size * 4),
    S = 4;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let r = 0,
        g = 0,
        b = 0,
        a = 0;
      for (let sy = 0; sy < S; sy++)
        for (let sx = 0; sx < S; sx++) {
          const c = shade(((x + (sx + 0.5) / S) / size) * 32, ((y + (sy + 0.5) / S) / size) * 32);
          if (c) {
            r += c[0];
            g += c[1];
            b += c[2];
            a++;
          }
        }
      const i = (y * size + x) * 4;
      if (a) {
        px[i] = r / a;
        px[i + 1] = g / a;
        px[i + 2] = b / a;
      }
      px[i + 3] = (a / (S * S)) * 255;
    }
  return px;
}

function png(size) {
  const raw = Buffer.alloc(size * (size * 4 + 1)),
    px = draw(size);
  for (let y = 0; y < size; y++) px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]),
      crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** An .ico holding PNG images (supported since Windows Vista). */
function ico(sizes) {
  const imgs = sizes.map(png),
    head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(sizes.length, 4);
  let offset = head.length;
  sizes.forEach((s, i) => {
    const e = 6 + 16 * i;
    head[e] = s >= 256 ? 0 : s;
    head[e + 1] = s >= 256 ? 0 : s;
    head.writeUInt16LE(1, e + 4);
    head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(imgs[i].length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += imgs[i].length;
  });
  return Buffer.concat([head, ...imgs]);
}

fs.mkdirSync(path.join(ROOT, "packaging"), { recursive: true });
fs.writeFileSync(path.join(ROOT, "packaging/icon.png"), png(512));
fs.writeFileSync(path.join(ROOT, "packaging/icon.ico"), ico([16, 24, 32, 48, 64, 128, 256]));
console.log("Wrote packaging/icon.png and packaging/icon.ico");
