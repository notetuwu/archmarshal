// A trial for the wallpaper routes against an already-running server (run: node scripts/test-wallpaper.mjs http://127.0.0.1:8891).
// Makes a small picture (a real PNG, made here), posts it, gets it back, and puts a theme that points at it.
const BASE = process.argv[2] || "http://127.0.0.1:8891";
let fails = 0;
const ok = (cond, what) => {
  if (!cond) {
    fails++;
    console.log("FAIL:", what);
  } else console.log("ok:", what);
};

// A 64×48 PNG: dark blue-grey with a warm band, made by hand (RGB, no filtering, zlib via node).
import zlib from "node:zlib";
function crc32(buf) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}
function chunk(type, data) {
  const t = Buffer.from(type),
    len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
}
const w = 64,
  h = 48;
const raw = Buffer.alloc(h * (1 + w * 3));
for (let y = 0; y < h; y++)
  for (let x = 0; x < w; x++) {
    const i = y * (1 + w * 3) + 1 + x * 3;
    const warm = y > h * 0.6;
    raw[i] = warm ? 200 : 24;
    raw[i + 1] = warm ? 90 : 27;
    raw[i + 2] = warm ? 40 : 38;
  }
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(w, 0);
ihdr.writeUInt32BE(h, 4);
ihdr[8] = 8;
ihdr[9] = 2;
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr),
  chunk("IDAT", zlib.deflateSync(raw)),
  chunk("IEND", Buffer.alloc(0)),
]);
const dataUrl = `data:image/png;base64,${png.toString("base64")}`;

const j = async (path, init) => {
  const r = await fetch(BASE + path, init);
  return { status: r.status, body: await r.json().catch(() => null), headers: r.headers };
};

// Post the picture.
const posted = await j("/api/wallpaper", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ which: "dark", data: dataUrl }),
});
ok(
  posted.status === 200 &&
    typeof posted.body?.url === "string" &&
    /^\/api\/wallpaper\/dark\.(png|jpe?g|webp|gif)$/.test(posted.body.url),
  `POST /api/wallpaper (${posted.status} ${posted.body?.url ?? ""})`,
);

// Get it back: the same bytes, served as a picture.
const got = await fetch(BASE + posted.body.url);
const back = Buffer.from(await got.arrayBuffer());
ok(
  got.status === 200 && got.headers.get("content-type")?.startsWith("image/"),
  `GET serves it as ${got.headers.get("content-type")} (${got.status})`,
);
ok(back.length === png.length && back.subarray(0, 8).equals(png.subarray(0, 8)), "the bytes come back the same");
ok(got.headers.get("x-content-type-options") === "nosniff", "nosniff header set");

// A junk picture is refused (the right data URL shape, the wrong bytes).
const junk = await j("/api/wallpaper", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    which: "dark",
    data: "data:image/png;base64," + Buffer.from("not a picture at all").toString("base64"),
  }),
});
ok(junk.status >= 400, `junk refused (${junk.status})`);
// A data URL that isn't one either.
const junk2 = await j("/api/wallpaper", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ which: "dark", data: "https://example.com/x.png" }),
});
ok(junk2.status >= 400, `non-data-url refused (${junk2.status})`);

// A theme pointing at the picture survives the round trip through the settings (cleanTheme keeps the ?v=).
const url = posted.body.url + "?v=123";
const put = await j("/api/settings", {
  method: "PUT",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ theme: { wallpaper: { dark: url, strength: 70, blur: 4, fit: "tile", pos: "top left" } } }),
});
const wp = put.body?.theme?.wallpaper;
ok(
  put.status === 200 &&
    wp?.dark === url &&
    wp.strength === 70 &&
    wp.blur === 4 &&
    wp.fit === "tile" &&
    wp.pos === "top left",
  "the wallpaper goes into the settings and comes back",
);
// …and an odd one is cleaned rather than kept.
const put2 = await j("/api/settings", {
  method: "PUT",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    theme: { wallpaper: { dark: "https://evil.example/x.png", strength: 500, fit: "sideways" } },
  }),
});
const wp2 = put2.body?.theme?.wallpaper;
ok(wp2?.dark === "" && wp2.strength === 100 && wp2.fit === "cover", "an odd wallpaper is cleaned");
// Put the good one back for the page to show.
await j("/api/settings", {
  method: "PUT",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    theme: { wallpaper: { dark: url, light: "", strength: 65, blur: 0, fit: "cover", pos: "center" } },
  }),
});

console.log(fails === 0 ? "all wallpaper tests pass" : `${fails} FAILURES`);
process.exit(fails === 0 ? 0 : 1);
