// The copy of Archmarshal that's used day to day ("live"), apart from the one being worked on: a built copy of this
// folder in ../archmarshal-live (a git worktree, detached), run without watching files, on the usual address
// (http://127.0.0.1:5180) and with the usual data (this folder's data/). So Archmarshal can be worked on from inside
// it (a Code chat in this folder): changes made here don't touch it until it's rebuilt (its Rebuild button, or
// `update`). `npm run dev` works with data of its own (data-dev/, see scripts/dev.mjs).
//
//   node scripts/live.mjs update   takes this folder as it is now (see snapshot()), installs what changed, builds the
//                                  page, and starts it again (what the person uses is then the new version)
//   node scripts/live.mjs start    starts it (hidden, in the background), if it isn't running
//   node scripts/live.mjs stop     stops it
//   node scripts/live.mjs status   says whether it runs, and which version it is
//   node scripts/live.mjs open     starts it if needed and opens it in a window of its own
//   node scripts/live.mjs rebuild  update, apart from the running copy (its Rebuild button)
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

const run = (cmd, args, cwd = root, quiet = false) =>
  execFileSync(cmd, args, {
    cwd,
    stdio: quiet ? "pipe" : "inherit",
    windowsHide: true,
    shell: win && /^(npm|npx)$/.test(cmd),
    encoding: "utf8",
  });
const read = () => {
  try {
    return JSON.parse(fs.readFileSync(state, "utf8"));
  } catch {
    return {};
  }
};
const write = (s) => fs.writeFileSync(state, JSON.stringify(s, null, 2));
const alive = (pid) => {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const free = (port) =>
  new Promise((ok) => {
    const s = net.createServer();
    s.once("error", () => ok(false));
    s.listen(port, "127.0.0.1", () => s.close(() => ok(true)));
  });
const answers = async () => {
  try {
    return (await fetch(`http://127.0.0.1:${PORT}/api/settings`, { signal: AbortSignal.timeout(2000) })).ok;
  } catch {
    return false;
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function stop() {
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

async function start() {
  const s = read();
  if (alive(s.pid) && (await answers())) {
    console.log(`It runs already: http://127.0.0.1:${PORT}`);
    return;
  }
  if (!fs.existsSync(path.join(live, "dist", "index.html")))
    throw new Error("There's no built copy yet: run `node scripts/live.mjs update` first.");
  // (The usual address must be free: the page keeps what it remembers per address. `npm run dev` moves aside by itself
  // when it's started after this; one that runs already has to be stopped first.)
  if (!(await free(PORT)))
    throw new Error(
      `Port ${PORT} is taken (is \`npm run dev\` running from before? Stop it, start this, then start it again: it takes the next free port and its own data).`,
    );
  fs.mkdirSync(path.join(data, "logs"), { recursive: true });
  const log = fs.openSync(path.join(data, "logs", "live.log"), "a");
  const { PORTAL_DATA: _d, APP_PORT: _a, API_PORT: _i, ...env } = process.env;
  const child = spawn(process.execPath, ["--import", "tsx", "server/main.ts", "--prod"], {
    // (ARCHMARSHAL_LIVE: this script, for its Rebuild button; see server/live.ts.)
    cwd: live,
    env: { ...env, PORT: String(PORT), PORTAL_DATA: data, ARCHMARSHAL_LIVE: path.join(root, "scripts", "live.mjs") },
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

// What's built: this folder as it is now, changes not committed and new files included (not what .gitignore leaves
// out), so what's worked on here, by hand or by a chat, is in the next build. It's taken as a commit of its own on top
// of the one checked out, made with an index of its own: the branch, and what's staged here, stay as they are.
function snapshot() {
  const idx = path.join(data, "live-index");
  const git = (args) =>
    execFileSync("git", args, {
      cwd: root,
      env: { ...process.env, GIT_INDEX_FILE: idx },
      windowsHide: true,
      encoding: "utf8",
    }).trim();
  fs.rmSync(idx, { force: true });
  try {
    git(["read-tree", "HEAD"]);
    git(["add", "-A"]);
    const tree = git(["write-tree"]),
      head = git(["rev-parse", "HEAD"]);
    if (tree === git(["rev-parse", "HEAD^{tree}"])) return head;
    return git(["commit-tree", tree, "-p", head, "-m", "Archmarshal as it was in the folder (built copy)"]);
  } finally {
    fs.rmSync(idx, { force: true });
  }
}

async function update() {
  const take = snapshot();
  if (!fs.existsSync(live)) run("git", ["worktree", "add", "--detach", live, take]);
  else run("git", ["checkout", "--detach", "--force", take], live);
  const commit = run("git", ["rev-parse", "HEAD"], live, true).trim();
  // Packages only when the lock file changed since the last install there.
  const lock = crypto
    .createHash("sha1")
    .update(fs.readFileSync(path.join(live, "package-lock.json")))
    .digest("hex");
  const s = read();
  if (s.lock !== lock || !fs.existsSync(path.join(live, "node_modules"))) {
    // (The copy in use runs from these packages, and Windows won't replace a program that runs (tsx's esbuild.exe, the
    // terminal's and onnxruntime's .node files): it's stopped first. Until then it goes on as it was.)
    if (alive(read().pid)) {
      console.log("Stopping the copy in use, so its packages can be replaced…");
      await stop();
    }
    console.log("Installing packages…");
    run("npm", ["ci", "--no-audit", "--no-fund"], live);
  }
  console.log("Building the page…");
  run("npx", ["vite", "build", "--logLevel", "warn"], live);
  write({ ...read(), lock, commit, builtAt: Date.now() });
  if (alive(read().pid)) await stop();
  await start();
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

async function open() {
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

// The Rebuild button: an update asked for by the running copy itself. It goes on apart from it (the server it would stop
// is the one that started it: stopping takes the server's whole tree, so this starts itself again with no parent left
// and leaves at once), and how it went is kept in live.json (`rebuild`), which the page reads while it waits.
async function rebuild() {
  if (!process.argv.includes("--apart") && !process.env.LIVE_REBUILD_APART) {
    fs.mkdirSync(path.join(data, "logs"), { recursive: true });
    // (A file of its own: cmd can't add to live.log while the running server holds it open, and then runs nothing.)
    const logFile = path.join(data, "logs", "live-rebuild.log");
    if (win) {
      // On Windows a process started as a child, detached or not, is found again by stop()'s taskkill /T through its
      // parents (seen: the rebuild was ended with the server, after building). Started by WMI, its parent is WMI's.
      const cmd = `cmd.exe /d /c ""${process.execPath}" "${import.meta.filename}" rebuild --apart > "${logFile}" 2>&1"`;
      const ps =
        "$s = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }; " +
        "$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $env:LIVE_CMD; CurrentDirectory = $env:LIVE_DIR; ProcessStartupInformation = $s }; " +
        'if ($r.ReturnValue -ne 0) { throw "Win32_Process.Create: $($r.ReturnValue)" }; $r.ProcessId';
      const pid = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], {
        env: { ...process.env, LIVE_CMD: cmd, LIVE_DIR: root },
        windowsHide: true,
        encoding: "utf8",
      }).trim();
      console.log(`Rebuilding apart from it (pid ${pid}); how it goes: ${logFile}`);
    } else {
      const log = fs.openSync(logFile, "w");
      spawn(process.execPath, [import.meta.filename, "rebuild", "--apart"], {
        cwd: root,
        detached: true,
        stdio: ["ignore", log, log],
      }).unref();
    }
    return;
  }
  const at = Date.now(),
    before = read().commit;
  write({ ...read(), rebuild: { at, state: "building" } });
  console.log(`--- Rebuild asked for, ${new Date(at).toLocaleString()} ---`);
  try {
    await update();
    write({ ...read(), rebuild: { at, state: "done" } });
  } catch (e) {
    let error = String(e.message || e).slice(0, 2000);
    // A build that fails stops before the running copy is touched. A new version that doesn't start is put back to
    // the one before (built again), so there's always one to use.
    if (!(await answers()) && before) {
      try {
        await stop();
        run("git", ["checkout", "--detach", "--force", before], live);
        // (Its packages too: a failed install may have left them half there.)
        run("npm", ["ci", "--no-audit", "--no-fund"], live);
        run("npx", ["vite", "build", "--logLevel", "warn"], live);
        write({
          ...read(),
          commit: before,
          lock: crypto
            .createHash("sha1")
            .update(fs.readFileSync(path.join(live, "package-lock.json")))
            .digest("hex"),
        });
        await start();
        error += "\n\nThe version before is running again.";
      } catch (e2) {
        error += `\n\nPutting the version before back didn't work either: ${e2.message}`;
      }
    }
    write({ ...read(), rebuild: { at, state: "failed", error } });
    throw e;
  }
}

async function status() {
  const s = read();
  console.log(alive(s.pid) ? `Running (pid ${s.pid}) on http://127.0.0.1:${PORT}` : "Not running.");
  if (s.commit) console.log(`Version: ${s.commit.slice(0, 7)}, built ${new Date(s.builtAt).toLocaleString()}`);
  if (s.rebuild)
    console.log(
      `Last rebuild: ${s.rebuild.state}, ${new Date(s.rebuild.at).toLocaleString()}${s.rebuild.error ? `\n${s.rebuild.error}` : ""}`,
    );
}

const what = process.argv[2] || "status";
const todo = { update, start, stop, status, open, rebuild }[what];
if (!todo) {
  console.log("node scripts/live.mjs update | start | stop | status | open | rebuild");
  process.exit(1);
}
todo().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
