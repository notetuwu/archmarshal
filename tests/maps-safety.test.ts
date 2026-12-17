// Map data (server/maps/), what must not happen: a full or unplugged drive, a source that sends more than it said or
// ignores the range asked for, or a damaged file ending Archmarshal or filling the disk; and a page of another site
// having tiles downloaded by naming their address in a picture.
// Run: npx tsx --test tests/maps-safety.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, it, mock } from "node:test";

const data = fs.mkdtempSync(path.join(os.tmpdir(), "maps-safe-data-")),
  folder = fs.mkdtempSync(path.join(os.tmpdir(), "maps-safe-"));
process.env.PORTAL_DATA = data;
let base = "",
  hits = 0,
  sent = 0,
  ended = 0;
const src = http.createServer((q, r) => {
  hits++;
  if (q.url === "/list") {
    r.writeHead(200, { "content-type": "application/json" });
    r.end(JSON.stringify({ version: "1", items: [] }));
    return;
  }
  if (q.url === "/small") {
    r.end("0123456789");
    return;
  }
  // (Anything else: without end, and without saying how much.)
  r.writeHead(200);
  const more = () => {
    if (r.destroyed || sent > 400e6) {
      ended++;
      r.end();
      return;
    }
    sent += 1e6;
    if (r.write(Buffer.alloc(1e6))) setImmediate(more);
    else r.once("drain", more);
  };
  r.on("close", () => {
    ended++;
  });
  more();
});
let F: typeof import("../server/maps/fetch"),
  P: typeof import("../server/maps/pmtiles"),
  M: typeof import("../server/maps/index"),
  T: typeof import("../server/maps/terrain");
let own: http.Server,
  at = "";
const json = (r: http.ServerResponse) => (s: number, b: unknown) => {
  r.writeHead(s, { "content-type": "application/json" });
  r.end(JSON.stringify(b));
};
before(async () => {
  await new Promise<void>((ok) => src.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${(src.address() as AddressInfo).port}`;
  process.env.MAPS_TERRAIN_LIST = `${base}/list`;
  fs.writeFileSync(path.join(data, "maps.json"), JSON.stringify({ folder }));
  F = await import("../server/maps/fetch");
  P = await import("../server/maps/pmtiles");
  M = await import("../server/maps/index");
  T = await import("../server/maps/terrain");
  own = http.createServer((q, r) => {
    const u = new URL(q.url!, "http://x");
    M.handleMaps(q, r, u.pathname, u.searchParams, async () => ({}), json(r))
      .then((hit) => {
        if (!hit) json(r)(404, {});
      })
      .catch((e) => {
        if (!r.headersSent) json(r)(500, { error: (e as Error).message });
        else r.end();
      });
  });
  await new Promise<void>((ok) => own.listen(0, "127.0.0.1", ok));
  at = `http://127.0.0.1:${(own.address() as AddressInfo).port}`;
});
after(() => {
  for (const s of [src, own]) {
    s.closeAllConnections();
    s.close();
  }
  for (const d of [data, folder]) fs.rmSync(d, { recursive: true, force: true });
});
const opts = (o: object = {}) => ({ signal: new AbortController().signal, limit: () => 0, tell: () => {}, ...o });
/** An address only a page of the named kind would ask with. */
const ask = (p: string, headers: Record<string, string>) =>
  new Promise<number>((ok, no) => {
    http
      .get(`${at}${p}`, { headers }, (r) => {
        r.resume();
        ok(r.statusCode!);
      })
      .on("error", no);
  });

it("a drive that can't be written to is an error of that download, not the end of the program", async () => {
  const dest = path.join(folder, "gone", "x.bin");
  fs.mkdirSync(`${dest}.part`, { recursive: true }); // (A folder where the file should be: opening it fails.)
  await assert.rejects(F.getUrl(`${base}/small`, dest, opts()));
  await new Promise((r) => setTimeout(r, 100)); // (An error nobody hears would end this test here.)
});
it("a source that sends more than it said is stopped", async () => {
  sent = 0;
  await assert.rejects(F.getUrl(`${base}/endless`, path.join(folder, "more.bin"), opts({ size: 5e6 })));
  assert.ok(sent < 100e6, `${sent / 1e6} MB came`);
  assert.ok(!fs.existsSync(path.join(folder, "more.bin")));
});
it("a source that ignores the range asked for isn't read into memory whole", async () => {
  sent = 0;
  await assert.rejects(P.readRange(`${base}/endless`, 0, 1000));
  assert.ok(sent < 100e6, `${sent / 1e6} MB came`);
});
it("a damaged directory is refused, however many entries it claims", () => {
  assert.throws(() => P.readDirectory(new Uint8Array([0xff, 0xff, 0xff, 0x7f, 1, 2]), 1));
});
it("a map file that can't be read is refused, and the program goes on", async () => {
  fs.mkdirSync(path.join(folder, "tiles", "bad.pmtiles"), { recursive: true });
  assert.ok((await ask("/api/maps/files/tiles/bad.pmtiles", {})) >= 400);
  assert.equal(await ask("/api/maps", {}), 200);
});
it("answers parts of the street map, its version, and no other file", async () => {
  fs.mkdirSync(path.join(folder, "tiles"), { recursive: true });
  fs.writeFileSync(path.join(folder, "tiles", "planet.pmtiles"), "0123456789");
  const get = (h: Record<string, string>) => fetch(`${at}/api/maps/files/tiles/planet.pmtiles`, { headers: h });
  const r = await get({ range: "bytes=2-4" });
  assert.deepEqual([r.status, r.headers.get("content-range"), await r.text()], [206, "bytes 2-4/10", "234"]);
  assert.ok(r.headers.get("etag"));
  assert.equal((await get({ range: "bytes=50-60" })).status, 416);
  assert.equal(await (await get({})).text(), "0123456789");
  for (const p of ["..%2Fmaps.json", "../../maps.json", "tiles/..%5C..%5Cx.pmtiles"])
    assert.notEqual(await ask(`/api/maps/files/${p}`, {}), 200, p);
});
it("a page of another site can't have tiles downloaded, or places looked up; the planner and a program can ask", async () => {
  hits = 0;
  const site = { "sec-fetch-site": "cross-site", "sec-fetch-mode": "no-cors", "sec-fetch-dest": "image" };
  assert.equal(await ask("/api/maps/terrain/3/1/1.webp", site), 403);
  assert.equal(await ask("/api/maps/place?q=x", site), 403);
  assert.equal(hits, 0);
  assert.equal(
    await ask("/api/maps/terrain/3/1/1.webp", {
      "sec-fetch-site": "cross-site",
      "sec-fetch-mode": "cors",
      origin: "http://127.0.0.1:5000",
    }),
    404,
    "no such tile, but asked",
  );
  assert.equal(await ask("/api/maps/terrain/3/1/1.webp", {}), 404);
});
it("an area isn't begun when its tiles don't fit on the drive, and where there are none nothing is written for each", async () => {
  const b: [number, number, number, number] = [7.6, 45.9, 7.8, 46.1];
  await T.saveArea(folder, b, 12, { signal: new AbortController().signal, limit: () => 0, tell: () => {} });
  assert.ok(!fs.existsSync(path.join(folder, "terrain", "tiles")), "no file per missing tile");
  const m = mock.method(fs, "statfsSync", () => ({ bavail: 1, bsize: 4096, blocks: 100 }) as any);
  try {
    assert.throws(() => T.roomFor(folder, 1), /room/);
  } finally {
    m.mock.restore();
  }
});
