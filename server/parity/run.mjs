// Sends the same requests to the Node server and the Rust one and compares what they answer (README.md).
//   node run.mjs <work folder> "<node command>" "<rust command>" [group …]
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const [, , work, nodeCmd, rustCmd, ...only] = process.argv,
  here = import.meta.dirname;
const groups = fs.readdirSync(here).filter((f) => f.endsWith(".json") && (!only.length || only.includes(f.slice(0, -5))));
const fake = process.env.FAKE || "http://127.0.0.1:9";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function start(side, cmd, group) {
  const root = path.join(work, side),
    data = path.join(root, "data"),
    project = path.join(root, "project");
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  fs.mkdirSync(path.join(project, "src"), { recursive: true });
  fs.writeFileSync(path.join(project, "README.md"), "# Sample\n\nTODO: more\n");
  fs.writeFileSync(path.join(project, "src", "a.js"), "export const a = 1;\n// FIXME: b\nexport const b = a + 1;\n");
  const git = (...a) => execFileSync("git", ["-C", project, ...a], { stdio: "ignore", env: { ...process.env, GIT_AUTHOR_DATE: "2026-01-01T00:00:00Z", GIT_COMMITTER_DATE: "2026-01-01T00:00:00Z" } });
  git("init", "-q", "-b", "main"), git("config", "user.name", "Test"), git("config", "user.email", "t@example.com");
  git("add", "."), git("commit", "-q", "-m", "First");
  execFileSync(process.execPath, [path.join(here, "seed.mjs"), data, project]);
  const empty = path.join(root, "strata");
  fs.mkdirSync(empty);
  const env = { ...process.env, PORTAL_DATA: data, PORTAL_DIST: process.env.DIST || "", STRATA_DATA_DIR: empty, PORT: side === "node" ? "19400" : "19600" };
  for (const k of ["ARCHMARSHAL_PACKAGED", "ARCHMARSHAL_HOME", "ARCHMARSHAL_LIVE", "APP_PORT", "API_PORT"]) delete env[k];
  const log = fs.openSync(path.join(work, `${group}-${side}.log`), "w");
  // (The Node server finds its made-up mail and its version by the folder it's started in: NODE_CWD, its repository.)
  const child = spawn(cmd, { shell: true, env, cwd: side === "node" && process.env.NODE_CWD ? process.env.NODE_CWD : root, stdio: ["ignore", log, log], windowsHide: true });
  for (let i = 0; i < 150; i++) {
    const m = /localhost:(\d+)/.exec(fs.readFileSync(path.join(work, `${group}-${side}.log`), "utf8"));
    if (m) return { side, data, project, port: Number(m[1]), pid: child.pid, kept: {} };
    await sleep(100);
  }
  throw new Error(`${side} didn't start: ${fs.readFileSync(path.join(work, `${group}-${side}.log`), "utf8").slice(-800)}`);
}
const stop = (s) => { try { execFileSync("taskkill", ["/T", "/F", "/PID", String(s.pid)], { stdio: "ignore" }); } catch { /* gone */ } };

const fill = (s, v) =>
  typeof v === "string"
    ? v.replaceAll("$PROJECT", s.project).replaceAll("$DATA", s.data).replaceAll("$FAKE", fake).replace(/\$\{(\w+)\}/g, (_, k) => s.kept[k] ?? `<${k}?>`)
    : Array.isArray(v) ? v.map((x) => fill(s, x)) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(s, x)])) : v;
function ask(s, c) {
  const body = c.raw !== undefined ? fill(s, c.raw) : c.body !== undefined ? JSON.stringify(fill(s, c.body)) : undefined,
    method = c.method || "GET";
  const headers = { host: `localhost:${s.port}`, ...(method !== "GET" ? { origin: `http://localhost:${s.port}`, "sec-fetch-site": "same-origin" } : {}), ...(body !== undefined ? { "content-type": "application/json", "content-length": Buffer.byteLength(body) } : {}), ...fill(s, c.headers || {}) };
  for (const k in headers) if (headers[k] === null) delete headers[k];
  return new Promise((ok) => {
    let text = [], late;
    const done = (r, why) => { clearTimeout(late); ok({ status: r?.statusCode ?? 0, why, type: r?.headers["content-type"], cache: r?.headers["cache-control"], range: r?.headers["content-range"], csp: r?.headers["content-security-policy"], body: Buffer.concat(text) }); };
    const q = http.request({ host: "127.0.0.1", port: s.port, method, path: fill(s, c.path), headers, agent: false }, (r) => {
      r.on("data", (d) => text.push(d));
      r.on("end", () => done(r));
      r.on("error", () => done(r, "cut"));
      if (c.stream) late = setTimeout(() => { done(r); q.destroy(); }, c.ms || 800);
    });
    if (!c.stream) late = setTimeout(() => { done(null, "no answer in time"); q.destroy(); }, c.ms || 20000);
    q.on("error", (e) => done(null, e.code));
    q.end(body);
  });
}
/** What differs by itself made equal. */
function plain(s, v, ignore, shape) {
  if (typeof v === "string") {
    if (shape) return "string";
    for (const [p, n] of [[s.project, "$PROJECT"], [s.data, "$DATA"], [path.dirname(s.data), "$ROOT"]])
      v = v.replaceAll(p, n).replaceAll(p.replaceAll("\\", "/"), n).replaceAll(p.replaceAll("\\", "\\\\"), n).replaceAll(p.toLowerCase(), n);
    // (Ids made of the time or of chance: a drive's "d" + time + chance, a worktree's eight hex letters.)
    v = v.replace(/\b([a-z])m[a-z0-9]{7}[a-z0-9]{0,4}\b/g, (m, k) => (/\d/.test(m) && "dopsk".includes(k) ? `${k}<id>` : m));
    v = v.replace(/(archmarshal\/|worktrees[\\/]+[^\\/]+[\\/]+)[0-9a-f]{8}\b/g, "$1<id>");
    return v.replace(/(localhost|127\.0\.0\.1):\d+/g, "$1:PORT").replace(/(?!00000000)[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/g, "<uuid>").replace(/20\d\d-\d\d-\d\dT[\d:.]+Z/g, "<time>");
  }
  if (typeof v === "number") return shape ? "number" : Math.abs(v - Date.now()) < 3 * 86400e3 ? "<now>" : v;
  if (Array.isArray(v)) return v.map((x) => plain(s, x, ignore, shape));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).filter(([k]) => !ignore.includes(k)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [plain(s, k, ignore), plain(s, x, ignore, shape)]));
  return v;
}
function parsed(text) {
  try { return JSON.parse(text); } catch { /* lines or text */ }
  return text.split(/\r?\n/).map((l) => { try { return JSON.parse(l.replace(/^data: /, "")); } catch { return l; } });
}
function differs(a, b, at = "") {
  if (a === b) return [];
  if (a && b && typeof a === "object" && typeof b === "object" && Array.isArray(a) === Array.isArray(b))
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => differs(a[k], b[k], `${at}.${k}`)).slice(0, 12);
  return [`${at || "."}: node ${JSON.stringify(a)?.slice(0, 220)} | rust ${JSON.stringify(b)?.slice(0, 220)}`];
}
const filesIn = (d, rel = "") => fs.readdirSync(path.join(d, rel), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesIn(d, path.join(rel, e.name)) : [path.join(rel, e.name)]));

let bad = 0, all = 0;
for (const g of groups) {
  const name = g.slice(0, -5), cases = JSON.parse(fs.readFileSync(path.join(here, g), "utf8"));
  const sides = await Promise.all([start("node", nodeCmd, name), start("rust", rustCmd, name)]);
  try {
    for (const c of cases) {
      all++;
      if (c.wait) await sleep(c.wait);
      const got = await Promise.all(sides.map((s) => ask(s, c)));
      const [a, b] = got.map((r, i) => {
        const text = r.body.toString("utf8"), json = parsed(text), s = sides[i];
        for (const [k, p] of Object.entries(c.keep || {})) s.kept[k] = p.split(".").reduce((o, x) => o?.[x], json);
        return plain(s, { ...r, body: json }, c.ignore || [], false);
      });
      if (c.shape) got.forEach((r, i) => { [a, b][i].body = plain(sides[i], parsed(r.body.toString("utf8")), c.ignore || [], true); });
      const d = differs(a, b);
      if (d.length) { bad++; console.log(`✗ ${name}: ${c.name || c.path}\n    ${d.join("\n    ")}`); }
    }
    await sleep(500);
    const skip = /(^|[\\/])(logs|runtime|cache|running\.json)/;
    const [fa, fb] = sides.map((s) => filesIn(s.data).filter((f) => !skip.test(f)).map((f) => [plain(s, f, []), path.join(s.data, f)]));
    // (Several files can have the same name once their ids are made equal: those are compared as a set, in order.)
    const group = (list, i) => { const m = new Map(); for (const [k, f] of list) { if (/\.(key|png|jpe?g|webp|bin|gz)$/i.test(k)) continue; (m.get(k) || m.set(k, []).get(k)).push(JSON.stringify(plain(sides[i], parsed(fs.readFileSync(f, "utf8")), c0))); } for (const l of m.values()) l.sort(); return m; };
    const c0 = ["id", "ms", "at", "since", "key", "port"];
    const [ma, mb] = [group(fa, 0), group(fb, 1)];
    for (const k of new Set([...ma.keys(), ...mb.keys()])) {
      const [x, y] = [ma, mb].map((m) => (m.has(k) ? m.get(k).map((t) => JSON.parse(t)) : "(no such file)"));
      const d = differs(x, y);
      if (d.length) { bad++; console.log(`✗ ${name}: file ${k}\n    ${d.slice(0, 6).join("\n    ")}`); }
    }
    console.log(`${name}: ${cases.length} requests`);
  } finally { sides.forEach(stop); await sleep(300); }
}
console.log(bad ? `${bad} differences in ${all} requests` : `The same: ${all} requests`);
process.exit(bad ? 1 : 0);
