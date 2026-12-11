// The copy of Archmarshal that's used day to day ("live"), apart from the one being worked on: a built copy of the
// main branch in ../archmarshal-live (a git worktree at main, detached), run without watching files, on the usual
// address (http://127.0.0.1:5180) and with the usual data (this folder's data/). Changes being made in this folder don't
// touch it, and `npm run dev` works with data of its own (data-dev/, see scripts/dev.mjs).
//
//   node scripts/live.mjs update   takes main as it is now: checks it out there, installs what changed, builds the page,
//                                  and starts it again (what the person uses is then the new version)
//   node scripts/live.mjs start    starts it (hidden, in the background), if it isn't running
//   node scripts/live.mjs stop     stops it
//   node scripts/live.mjs status   says whether it runs, and which version of main it is
//   node scripts/live.mjs open     starts it if needed and opens it in a window of its own
import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const live = path.resolve(root, "..", "archmarshal-live");
const data = path.join(root, "data");
const state = path.join(data, "live.json");
const PORT = Number(process.env.LIVE_PORT) || 5180;
const win = process.platform === "win32";

const run = (cmd, args, cwd = root, quiet = false) => execFileSync(cmd, args, { cwd, stdio: quiet ? "pipe" : "inherit", windowsHide: true, shell: win && /^(npm|npx)$/.test(cmd), encoding: "utf8" });
const read = () => { try { return JSON.parse(fs.readFileSync(state, "utf8")); } catch { return {}; } };
const write = (s) => fs.writeFileSync(state, JSON.stringify(s, null, 2));
const alive = (pid) => { if (!pid) return false; try { process.kill(pid, 0); return true; } catch { return false; } };
const free = (port) => new Promise((ok) => { const s = net.createServer(); s.once("error", () => ok(false)); s.listen(port, "127.0.0.1", () => s.close(() => ok(true))); });
const answers = async () => { try { return (await fetch(`http://127.0.0.1:${PORT}/api/settings`, { signal: AbortSignal.timeout(2000) })).ok; } catch { return false; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function stop() {
  const s = read();
  if (!alive(s.pid)) { console.log("It isn't running."); write({ ...s, pid: 0 }); return; }
  // (The whole tree: the server and the apps' helpers it started.)
  if (win) { try { run("taskkill", ["/T", "/F", "/PID", String(s.pid)], root, true); } catch { /* gone meanwhile */ } }
  else process.kill(s.pid);
  for (let i = 0; i < 40 && alive(s.pid); i++) await sleep(100);
  write({ ...s, pid: 0 });
  console.log("Stopped.");
}

async function start() {
  const s = read();
  if (alive(s.pid) && await answers()) { console.log(`It runs already: http://127.0.0.1:${PORT}`); return; }
  if (!fs.existsSync(path.join(live, "dist", "index.html"))) throw new Error("There's no built copy yet: run `node scripts/live.mjs update` first.");
  // (The usual address must be free: the page keeps what it remembers per address. `npm run dev` moves aside by itself
  // when it's started after this; one that runs already has to be stopped first.)
  if (!(await free(PORT))) throw new Error(`Port ${PORT} is taken (is \`npm run dev\` running from before? Stop it, start this, then start it again: it takes the next free port and its own data).`);
  fs.mkdirSync(path.join(data, "logs"), { recursive: true });
  const log = fs.openSync(path.join(data, "logs", "live.log"), "a");
  const { PORTAL_DATA: _d, APP_PORT: _a, API_PORT: _i, ...env } = process.env;
  const child = spawn(process.execPath, ["--import", "tsx", "server/main.ts", "--prod"], {
    cwd: live, env: { ...env, PORT: String(PORT), PORTAL_DATA: data }, detached: true, windowsHide: true, stdio: ["ignore", log, log],
  });
  child.unref();
  write({ ...s, pid: child.pid, startedAt: Date.now() });
  for (let i = 0; i < 120 && !(await answers()); i++) await sleep(250);
  if (!(await answers())) throw new Error(`It didn't answer within 30 s; see ${path.join(data, "logs", "live.log")}.`);
  console.log(`Running: http://127.0.0.1:${PORT} (version ${read().commit?.slice(0, 7) || "?"})`);
}

async function update() {
  if (!fs.existsSync(live)) run("git", ["worktree", "add", "--detach", live, "main"]);
  else run("git", ["checkout", "--detach", "--force", "main"], live);
  const commit = run("git", ["rev-parse", "HEAD"], live, true).trim();
  // Packages only when the lock file changed since the last install there.
  const lock = crypto.createHash("sha1").update(fs.readFileSync(path.join(live, "package-lock.json"))).digest("hex");
  const s = read();
  if (s.lock !== lock || !fs.existsSync(path.join(live, "node_modules"))) { console.log("Installing packages…"); run("npm", ["ci", "--no-audit", "--no-fund"], live); }
  console.log("Building the page…");
  run("npx", ["vite", "build", "--logLevel", "warn"], live);
  write({ ...read(), lock, commit, builtAt: Date.now() });
  if (alive(read().pid)) await stop();
  await start();
}

// Its own window, as the trip planner has without WebView2: a Chromium browser in app mode (no tabs, no address bar),
// with a profile of its own in data/window. Chrome, Brave or Chromium before Edge (Edge adds its own prompts).
const BROWSERS = ["Google\\Chrome\\Application\\chrome.exe", "BraveSoftware\\Brave-Browser\\Application\\brave.exe", "Chromium\\Application\\chrome.exe", "Microsoft\\Edge\\Application\\msedge.exe"]
  .flatMap((exe) => [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA].filter(Boolean).map((base) => path.join(base, exe)));

async function open() {
  if (!(await answers())) await start();
  const browser = BROWSERS.find((p) => fs.existsSync(p));
  if (!browser) throw new Error(`No Chromium browser found for a window of its own; open http://127.0.0.1:${PORT} in a browser.`);
  spawn(browser, [`--app=http://127.0.0.1:${PORT}/`, `--user-data-dir=${path.join(data, "window")}`, "--no-first-run", "--no-default-browser-check", "--window-size=1500,950"],
    { stdio: "ignore", detached: true }).unref();
  console.log(`Opened its window (${path.basename(browser)}).`);
}

async function status() {
  const s = read();
  console.log(alive(s.pid) ? `Running (pid ${s.pid}) on http://127.0.0.1:${PORT}` : "Not running.");
  if (s.commit) console.log(`Version: ${s.commit.slice(0, 7)}, built ${new Date(s.builtAt).toLocaleString()}`);
  try { const behind = run("git", ["rev-list", "--count", `${s.commit}..main`], root, true).trim(); if (behind !== "0") console.log(`main is ${behind} commit(s) ahead: \`node scripts/live.mjs update\` takes them.`); } catch { /* no commit yet */ }
}

const what = process.argv[2] || "status";
const todo = { update, start, stop, status, open }[what];
if (!todo) { console.log("node scripts/live.mjs update | start | stop | status | open"); process.exit(1); }
todo().catch((e) => { console.error(e.message); process.exit(1); });
