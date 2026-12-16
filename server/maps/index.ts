// Settings → Map data (shared/maps.ts says what it is): the folder, the queue of downloads that runs in the background
// (one at a time: it's one hard drive), the speed limit and the night hours, and the routes the maps read from.
//
//   GET    /api/maps                         → MapsState
//   PUT    /api/maps { folder?, rate?, night?, paused? } → MapsState
//   POST   /api/maps/pieces/:piece           queue a piece (or its newer version)
//   DELETE /api/maps/pieces/:piece           take it out of the queue, and its partial file with it
//   DELETE /api/maps/pieces/:piece/files     delete the downloaded files
//   POST   /api/maps/areas { name, bounds, maxZoom }   save an area's height map for offline
//   DELETE /api/maps/areas/:id               forget the area (its tiles stay: other areas and the map use them too)
//   GET    /api/maps/place?q=                places by name with their bounds (Nominatim), to pick an area
//   GET    /api/maps/terrain/:z/:x/:y.webp   a height map tile (terrain.ts)
//   GET    /api/maps/files/tiles/planet.pmtiles   the street map, by ranges, as PMTiles readers ask
//
// Kept in DATA/maps.json. A download under way when the server stops goes on from where it was when it starts again.
import { spawn } from "node:child_process";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { MAP_PIECES, type MapArea, type MapHave, type MapJob, type MapPiece, type MapsState } from "../../shared/maps";
import { DATA } from "../store";
import { sendFile } from "../drive/send";
import { getUrl, HEADERS, roomFor } from "./fetch";
import { newest, PIECES } from "./sources";
import { AREA_LIMIT, countTiles, keptLately, MAX_ZOOM, saveArea, terrainTile } from "./terrain";

type Queued = { piece: MapPiece } | { area: string };
interface Kept {
  folder: string | null; rate: number; night: { on: boolean; from: number; to: number }; paused: boolean;
  queue: Queued[]; have: Partial<Record<MapPiece, MapHave>>;
  /** The version a partial file belongs to: a newer one throws it away. */
  parts: Partial<Record<MapPiece, string>>;
  areas: MapArea[];
  /** Height map tiles kept, counted as they come. */
  kept: { tiles: number; bytes: number };
}
const FILE = path.join(DATA, "maps.json");
const fresh = (): Kept => ({ folder: null, rate: 0, night: { on: false, from: 1, to: 7 }, paused: false, queue: [], have: {}, parts: {}, areas: [], kept: { tiles: 0, bytes: 0 } });

// (Kept on globalThis, so a reload of this module while developing doesn't start a second queue.)
const me: { kept: Kept | null; job: MapJob | null; ctrl: AbortController | null; running: boolean; wake: (() => void) | null } =
  ((globalThis as any).__maps ||= { kept: null, job: null, ctrl: null, running: false, wake: null });

function kept(): Kept {
  if (!me.kept) { try { me.kept = { ...fresh(), ...JSON.parse(fs.readFileSync(FILE, "utf8")) }; } catch { me.kept = fresh(); } }
  return me.kept!;
}
function save() {
  const k = kept();
  // (The tiles the map fetched lately join the count.)
  k.kept = { tiles: k.kept.tiles + keptLately.tiles, bytes: k.kept.bytes + keptLately.bytes };
  keptLately.tiles = 0; keptLately.bytes = 0;
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(FILE + ".tmp", JSON.stringify(k, null, 1));
  fs.renameSync(FILE + ".tmp", FILE);
}
// (On a timer an error would end Archmarshal: a file that can't be written now is tried again.)
setInterval(() => { try { if (keptLately.tiles && me.kept) save(); } catch (e) { console.error("[maps]", (e as Error).message); } }, 60_000).unref();

const same = (a: Queued, b: Queued) => ("piece" in a && "piece" in b && a.piece === b.piece) || ("area" in a && "area" in b && a.area === b.area);
const mb = () => Math.max(0, kept().rate) * 1e6;

/** Inside the night hours (or none set). */
function mayRun(now = new Date()) {
  const n = kept().night;
  if (!n.on || n.from === n.to) return true;
  const h = now.getHours();
  return n.from < n.to ? h >= n.from && h < n.to : h >= n.from || h < n.to;
}
/** When the night hours begin next. */
function nextStart(now = new Date()) {
  const t = new Date(now); t.setMinutes(0, 0, 0); t.setHours(kept().night.from);
  if (t <= now) t.setDate(t.getDate() + 1);
  return t.getTime();
}

function diskOf(folder: string | null): { free: number | null; disk: number | null } {
  if (!folder) return { free: null, disk: null };
  try { const s = fs.statfsSync(fs.existsSync(folder) ? folder : path.parse(folder).root); return { free: s.bavail * s.bsize, disk: s.blocks * s.bsize }; } catch { return { free: null, disk: null }; }
}

export function state(): MapsState {
  const k = kept();
  return {
    folder: k.folder, ...diskOf(k.folder), rate: k.rate, night: k.night, paused: k.paused,
    pieces: MAP_PIECES.map((id) => {
      const part = k.folder ? path.join(k.folder, PIECES[id].file) + ".part" : "";
      let partial = 0;
      try { if (part) partial = fs.statSync(part).size; } catch { /* none */ }
      return { id, about: PIECES[id].about, have: k.have[id] || null, queued: k.queue.some((q) => same(q, { piece: id })), partial };
    }),
    terrain: { tiles: k.kept.tiles + keptLately.tiles, bytes: k.kept.bytes + keptLately.bytes, areas: k.areas },
    job: me.job,
    urls: { tiles: "/api/maps/files/tiles/planet.pmtiles", terrain: "/api/maps/terrain/{z}/{x}/{y}.webp" },
  };
}

// ---- The queue --------------------------------------------------------------------------------------------------------

const sleep = (ms: number) => new Promise<void>((ok) => { const t = setTimeout(done, ms); function done() { clearTimeout(t); me.wake = null; ok(); } me.wake = done; });
/** Something changed (a piece queued, the limit, the hours): the queue looks again at once. */
function poke() { me.wake?.(); if (!me.running) void run(); }

async function run() {
  if (me.running) return;
  me.running = true;
  let fails = 0;
  try {
    for (;;) {
      const k = kept();
      const next = k.queue[0];
      if (!next || !k.folder || k.paused) { me.job = null; return; }
      if (!mayRun()) {
        const until = nextStart();
        me.job = { ...("piece" in next ? { piece: next.piece } : { area: next.area }), phase: "waiting", done: 0, total: 0, rate: 0, note: "night", until };
        await sleep(Math.min(until - Date.now(), 600_000));
        continue;
      }
      const ctrl = new AbortController();
      me.ctrl = ctrl;
      // (Out of the night hours while it runs: stopped, to go on from there when they come again.)
      const watch = setInterval(() => { if (!mayRun()) ctrl.abort(); }, 30_000);
      try {
        if ("piece" in next) await getPiece(next.piece, k.folder, ctrl.signal);
        else await getArea(next.area, k.folder, ctrl.signal);
        k.queue = k.queue.filter((q) => !same(q, next));
        save();
        fails = 0;
      } catch (e) {
        if (ctrl.signal.aborted) continue;
        fails++;
        // (Damaged: the same file again would be as bad, and it's up to 140 GB. Tomorrow there may be another.)
        const wait = (e as { damaged?: true }).damaged ? 86_400_000 : Math.min(30 * 60_000, 30_000 * 2 ** Math.min(fails - 1, 6));
        me.job = { ...(me.job || { done: 0, total: 0 }), ...("piece" in next ? { piece: next.piece, area: undefined } : { area: next.area, piece: undefined }), phase: "error", rate: 0, note: (e as Error).message, until: Date.now() + wait };
        console.error("[maps]", (e as Error).message);
        await sleep(wait);
      } finally {
        clearInterval(watch);
        me.ctrl = null;
      }
    }
  } finally {
    me.running = false;
  }
}

async function getPiece(piece: MapPiece, folder: string, signal: AbortSignal) {
  const k = kept();
  me.job = { piece, phase: "looking", done: 0, total: 0, rate: 0, note: "" };
  const dest = path.join(folder, PIECES[piece].file);
  const src = await newest(piece, fs.existsSync(`${dest}.part`) ? k.parts[piece] : "");
  if (k.have[piece]?.version === src.version && (piece === "search" ? fs.existsSync(path.join(folder, "search", "photon_data")) : fs.existsSync(dest))) return;
  // (A partial file of an older version can't be added to.)
  if (k.parts[piece] && k.parts[piece] !== src.version) fs.rmSync(`${dest}.part`, { force: true });
  k.parts[piece] = src.version; save();
  let partial = 0;
  try { partial = fs.statSync(`${dest}.part`).size; } catch { /* none */ }
  // Room for it (and for search, for it unpacked beside it), with 10 GB to spare.
  const size = src.size || PIECES[piece].about;
  const need = size - partial + (piece === "search" ? size * 1.6 : 0);
  roomFor(folder, need);
  await getUrl(src.url, dest, {
    signal, limit: mb, size: src.size || undefined, md5: src.md5,
    tell: (g) => { me.job = { piece, phase: g.rate === 0 && g.done >= g.total && src.md5 ? "checking" : "downloading", done: g.done, total: g.total || size, rate: g.rate, note: "" }; },
  });
  let bytes = fs.statSync(dest).size;
  if (piece === "search") bytes = await unpackSearch(folder, dest, signal);
  k.have[piece] = { version: src.version, bytes, at: Date.now() };
  delete k.parts[piece];
  save();
}

/** Photon's database, unpacked beside its archive (Windows' own tar reads bzip2); the old one goes once the new is in. */
async function unpackSearch(folder: string, archive: string, signal: AbortSignal): Promise<number> {
  const dir = path.join(folder, "search"), into = path.join(dir, "new");
  me.job = { piece: "search", phase: "unpacking", done: 0, total: 0, rate: 0, note: "" };
  fs.rmSync(into, { recursive: true, force: true });
  fs.mkdirSync(into, { recursive: true });
  const tar = process.platform === "win32" ? path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe") : "tar";
  await new Promise<void>((ok, fail) => {
    const p = spawn(tar, ["-xjf", archive, "-C", into], { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
    let err = "", full = "";
    const room = setInterval(() => { try { roomFor(folder, 0); } catch (e) { full = (e as Error).message; p.kill(); } }, 2000);
    p.stderr.on("data", (d) => { err += d; });
    signal.addEventListener("abort", () => p.kill(), { once: true });
    p.on("error", (e) => { clearInterval(room); fail(e); });
    p.on("close", (code) => (clearInterval(room), code === 0 ? ok() : fail(new Error(full || (signal.aborted ? "Cancelled" : `Unpacking the search database failed: ${err.trim().slice(-300) || `tar ended with ${code}`}`)))));
  });
  const got = path.join(into, "photon_data"), to = path.join(dir, "photon_data");
  if (!fs.existsSync(got)) throw new Error("The search database's archive didn't hold a photon_data folder.");
  fs.rmSync(to, { recursive: true, force: true });
  fs.renameSync(got, to);
  fs.rmSync(into, { recursive: true, force: true });
  fs.rmSync(archive, { force: true });
  return sizeOfDir(to);
}
function sizeOfDir(dir: string): number {
  let n = 0;
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, d.name); n += d.isDirectory() ? sizeOfDir(p) : fs.statSync(p).size; }
  return n;
}

async function getArea(id: string, folder: string, signal: AbortSignal) {
  const k = kept();
  const a = k.areas.find((x) => x.id === id);
  if (!a) return;
  me.job = { area: id, phase: "looking", done: 0, total: 0, rate: 0, note: "" };
  const got = await saveArea(folder, a.bounds, a.maxZoom, {
    signal, limit: mb,
    tell: (p) => { me.job = { area: id, phase: p.phase, done: p.done, total: p.total, rate: p.rate, note: "" }; Object.assign(a, { tiles: p.tiles, bytes: p.bytes, left: p.left }); },
  });
  Object.assign(a, { tiles: got.tiles, bytes: got.bytes, left: 0, at: Date.now() });
  save();
}

/** Starts the queue when the server starts (what was under way goes on). */
export function startMaps() { if (kept().queue.length) void run(); }

// ---- Routes -----------------------------------------------------------------------------------------------------------

type Json = (status: number, body: unknown) => void;
const isPiece = (s: string): s is MapPiece => (MAP_PIECES as string[]).includes(s);

const OWN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
/** Another page of this computer (the trip planner, the map app) may read the map data: it's public data. */
function allow(req: IncomingMessage, res: ServerResponse) {
  const o = req.headers.origin;
  if (o && OWN.test(o)) { res.setHeader("Access-Control-Allow-Origin", o); res.setHeader("Vary", "Origin"); res.setHeader("Access-Control-Expose-Headers", "Content-Length, Content-Range, ETag"); }
}

export async function handleMaps(req: IncomingMessage, res: ServerResponse, p: string, query: URLSearchParams, body: () => Promise<any>, json: Json): Promise<boolean> {
  const m = req.method || "GET";
  const k = kept();
  // (Asking for a tile downloads it to the drive. A page of another site could ask for millions by naming them as
  // pictures, which a browser fetches without an Origin: it says where they're from, though.)
  if (req.headers["sec-fetch-site"] === "cross-site" && !OWN.test(req.headers.origin || "")) return json(403, { error: "Not for you." }), true;
  if (m === "OPTIONS" && (p.startsWith("/api/maps/terrain/") || p.startsWith("/api/maps/files/"))) {
    allow(req, res); res.setHeader("Access-Control-Allow-Headers", "Range, If-Match, If-None-Match"); res.setHeader("Access-Control-Allow-Methods", "GET, HEAD"); res.writeHead(204); res.end(); return true;
  }
  let r: RegExpExecArray | null;
  if ((r = /^\/api\/maps\/terrain\/(\d{1,2})\/(\d+)\/(\d+)\.webp$/.exec(p)) && (m === "GET" || m === "HEAD")) {
    allow(req, res);
    const [z, x, y] = [Number(r[1]), Number(r[2]), Number(r[3])];
    if (!k.folder) return json(404, { error: "No folder for map data is chosen (Settings → Map data)." }), true;
    if (z > MAX_ZOOM || x >= 2 ** z || y >= 2 ** z) { res.writeHead(404); res.end(); return true; }
    try {
      const b = await terrainTile(k.folder, z, x, y);
      if (!b) { res.writeHead(404, { "Cache-Control": "public, max-age=86400" }); res.end(); return true; }
      res.writeHead(200, { "Content-Type": "image/webp", "Content-Length": b.length, "Cache-Control": "public, max-age=604800" });
      res.end(m === "HEAD" ? undefined : b);
    } catch (e) {
      res.writeHead(503, { "Content-Type": "text/plain" }); res.end((e as Error).message);
    }
    return true;
  }
  if ((r = /^\/api\/maps\/files\/(tiles\/[\w.-]+\.pmtiles)$/.exec(p)) && (m === "GET" || m === "HEAD")) {
    allow(req, res);
    const file = k.folder ? path.join(k.folder, r[1]) : "";
    let size = 0;
    try { size = fs.statSync(file).size; } catch { res.writeHead(404); res.end(); return true; }
    // (Drive's own way to send a file: one that can't be read is a refusal, and it's closed when the map breaks off.)
    try { await sendFile(req, res, file, { "Content-Type": "application/octet-stream", "X-Content-Type-Options": "nosniff", "Accept-Ranges": "bytes", ETag: `"${size}-${k.have.tiles?.version || ""}"` }, true); }
    catch (e) { if (res.headersSent) res.end(); else json((e as { status?: number }).status || 500, { error: "That map file can't be read right now." }); }
    return true;
  }
  if (p === "/api/maps" && m === "GET") return json(200, state()), true;
  if (p === "/api/maps" && m === "PUT") {
    const b = await body();
    if (typeof b.folder === "string") {
      const f = b.folder.trim();
      if (!path.isAbsolute(f)) return json(400, { error: "That isn't a full path." }), true;
      if (me.ctrl) me.ctrl.abort();
      fs.mkdirSync(f, { recursive: true });
      k.folder = f;
    }
    if (typeof b.rate === "number" && b.rate >= 0 && b.rate <= 10_000) k.rate = b.rate;
    if (b.night && typeof b.night === "object") {
      const h = (v: unknown, d: number) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 23 ? (v as number) : d);
      k.night = { on: !!b.night.on, from: h(b.night.from, k.night.from), to: h(b.night.to, k.night.to) };
    }
    if (typeof b.paused === "boolean") { k.paused = b.paused; if (b.paused) me.ctrl?.abort(); }
    save(); poke();
    return json(200, state()), true;
  }
  if ((r = /^\/api\/maps\/pieces\/(\w+)(\/files)?$/.exec(p)) && isPiece(r[1])) {
    const piece = r[1];
    if (m === "POST" && !r[2]) {
      if (!k.folder) return json(400, { error: "Choose a folder for map data first." }), true;
      if (!k.queue.some((q) => same(q, { piece }))) k.queue.push({ piece });
      save(); poke();
      return json(200, state()), true;
    }
    if (m === "DELETE" && !r[2]) {
      const first = k.queue[0];
      k.queue = k.queue.filter((q) => !same(q, { piece }));
      if (first && same(first, { piece })) { me.ctrl?.abort(); me.job = null; }
      if (k.folder) fs.rmSync(path.join(k.folder, PIECES[piece].file) + ".part", { force: true });
      delete k.parts[piece];
      save(); poke();
      return json(200, state()), true;
    }
    if (m === "DELETE" && r[2]) {
      if (k.queue[0] && same(k.queue[0], { piece })) return json(409, { error: "It's downloading: stop it first." }), true;
      if (k.folder) {
        fs.rmSync(path.join(k.folder, PIECES[piece].file), { force: true });
        if (piece === "search") fs.rmSync(path.join(k.folder, "search", "photon_data"), { recursive: true, force: true });
      }
      delete k.have[piece];
      save();
      return json(200, state()), true;
    }
  }
  if (p === "/api/maps/areas" && m === "POST") {
    const b = await body();
    const bounds = Array.isArray(b.bounds) && b.bounds.length === 4 && b.bounds.every((n: unknown) => typeof n === "number" && Number.isFinite(n)) ? b.bounds as [number, number, number, number] : null;
    if (!bounds || bounds[0] < -180 || bounds[2] > 180 || bounds[1] < -90 || bounds[3] > 90 || bounds[0] >= bounds[2] || bounds[1] >= bounds[3]) return json(400, { error: "Those aren't an area's bounds." }), true;
    const maxZoom = Number.isInteger(b.maxZoom) ? Math.max(0, Math.min(MAX_ZOOM, b.maxZoom)) : MAX_ZOOM;
    if (!k.folder) return json(400, { error: "Choose a folder for map data first." }), true;
    const n = countTiles(bounds, maxZoom);
    if (n > AREA_LIMIT) return json(400, { error: `That's ${Math.round(n / 1e6)} million tiles: too big for one area. Pick a smaller area or a lower detail.` }), true;
    const area: MapArea = { id: Math.random().toString(36).slice(2, 10), name: String(b.name || "Area").slice(0, 120), bounds, maxZoom, tiles: 0, bytes: 0, left: n, at: Date.now() };
    k.areas.push(area);
    k.queue.push({ area: area.id });
    save(); poke();
    return json(200, state()), true;
  }
  if ((r = /^\/api\/maps\/areas\/(\w+)$/.exec(p)) && m === "DELETE") {
    const id = r[1];
    const first = k.queue[0];
    k.queue = k.queue.filter((q) => !same(q, { area: id }));
    if (first && same(first, { area: id })) { me.ctrl?.abort(); me.job = null; }
    k.areas = k.areas.filter((a) => a.id !== id);
    save(); poke();
    return json(200, state()), true;
  }
  if (p === "/api/maps/place" && m === "GET") {
    const q = (query.get("q") || "").trim().slice(0, 200);
    if (!q) return json(200, { places: [] }), true;
    const u = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q=${encodeURIComponent(q)}`;
    const got = await fetch(u, { headers: HEADERS, signal: AbortSignal.timeout(15_000) }).then((x) => (x.ok ? x.json() : Promise.reject(new Error(`Nominatim answered ${x.status}.`))));
    const places = (got as any[]).map((x) => {
      const [s, n, w, e] = (x.boundingbox as string[]).map(Number);
      const bounds: [number, number, number, number] = [w, s, e, n];
      return { name: x.display_name as string, kind: x.type as string, bounds, tiles: [14, 15, 16, 17, 18].map((z) => countTiles(bounds, z)) };
    });
    return json(200, { places }), true;
  }
  return false;
}
