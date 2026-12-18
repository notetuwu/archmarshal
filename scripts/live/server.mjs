// Starting, stopping and opening the live copy, and saying how it stands (scripts/live.mjs start, stop, open, status).
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  PORT,
  alive,
  answers,
  data,
  free,
  live,
  program,
  read,
  root,
  run,
  self,
  sleep,
  win,
  write,
} from "./common.mjs";

export async function stop() {
  const s = read();
  if (!alive(s.pid)) {
    console.log("It isn't running.");
    write({ ...s, pid: 0 });
    return;
  }
  // (The whole tree: the server and the apps' helpers it started.)
  if (win) {
    try {
      run("taskkill", ["/T", "/F", "/PID", String(s.pid)], root, true);
    } catch {
      /* gone meanwhile */
    }
  } else process.kill(s.pid);
  for (let i = 0; i < 40 && alive(s.pid); i++) await sleep(100);
  write({ ...s, pid: 0 });
  console.log("Stopped.");
}

export async function start() {
  const s = read();
  if (alive(s.pid) && (await answers())) {
    console.log(`It runs already: http://127.0.0.1:${PORT}`);
    return;
  }
  const { built, running } = program();
  if (!fs.existsSync(path.join(live, "dist", "index.html")) || !fs.existsSync(built))
    throw new Error("There's no built copy yet: run `node scripts/live.mjs update` first.");
  // (The usual address must be free: the page keeps what it remembers per address. `npm run dev` moves aside by itself
  // when it's started after this; one that runs already has to be stopped first.)
  if (!(await free(PORT)))
    throw new Error(
      `Port ${PORT} is taken (is \`npm run dev\` running from before? Stop it, start this, then start it again: it takes the next free port and its own data).`,
    );
  fs.mkdirSync(path.join(data, "logs"), { recursive: true });
  const log = fs.openSync(path.join(data, "logs", "live.log"), "a");
  // (Its own data, page and port, not those of a copy whose shell this runs in.)
  const { PORTAL_DATA: _d, PORTAL_DIST: _p, APP_PORT: _a, API_PORT: _i, ...env } = process.env;
  // (The program last built is what runs: it isn't running now, so its copy can be replaced.)
  fs.mkdirSync(path.dirname(running), { recursive: true });
  fs.copyFileSync(built, running);
  // (--no-window: it runs hidden in the background; `open` opens its window.)
  const child = spawn(running, ["--prod", "--no-window"], {
    // (ARCHMARSHAL_LIVE: this script, for its Rebuild button; see server/src/live.)
    cwd: live,
    env: { ...env, PORT: String(PORT), PORTAL_DATA: data, ARCHMARSHAL_LIVE: self },
    detached: true,
    windowsHide: true,
    stdio: ["ignore", log, log],
  });
  child.unref();
  write({ ...s, pid: child.pid, startedAt: Date.now() });
  for (let i = 0; i < 120 && !(await answers()); i++) await sleep(250);
  if (!(await answers())) throw new Error(`It didn't answer within 30 s; see ${path.join(data, "logs", "live.log")}.`);
  console.log(`Running: http://127.0.0.1:${PORT} (version ${read().commit?.slice(0, 7) || "?"})`);
}

// Its own window, as the trip planner has without WebView2: a Chromium browser in app mode (no tabs, no address bar),
// with a profile of its own in data/window. Chrome, Brave or Chromium before Edge (Edge adds its own prompts).
const BROWSERS = [
  "Google\\Chrome\\Application\\chrome.exe",
  "BraveSoftware\\Brave-Browser\\Application\\brave.exe",
  "Chromium\\Application\\chrome.exe",
  "Microsoft\\Edge\\Application\\msedge.exe",
].flatMap((exe) =>
  [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA]
    .filter(Boolean)
    .map((base) => path.join(base, exe)),
);

export async function open() {
  if (!(await answers())) await start();
  const browser = BROWSERS.find((p) => fs.existsSync(p));
  if (!browser)
    throw new Error(`No Chromium browser found for a window of its own; open http://127.0.0.1:${PORT} in a browser.`);
  spawn(
    browser,
    [
      `--app=http://127.0.0.1:${PORT}/`,
      `--user-data-dir=${path.join(data, "window")}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--window-size=1500,950",
    ],
    { stdio: "ignore", detached: true },
  ).unref();
  console.log(`Opened its window (${path.basename(browser)}).`);
}

export async function status() {
  const s = read();
  console.log(alive(s.pid) ? `Running (pid ${s.pid}) on http://127.0.0.1:${PORT}` : "Not running.");
  if (s.commit) console.log(`Version: ${s.commit.slice(0, 7)}, built ${new Date(s.builtAt).toLocaleString()}`);
  if (s.rebuild)
    console.log(
      `Last rebuild: ${s.rebuild.state}, ${new Date(s.rebuild.at).toLocaleString()}${s.rebuild.error ? `\n${s.rebuild.error}` : ""}`,
    );
}
