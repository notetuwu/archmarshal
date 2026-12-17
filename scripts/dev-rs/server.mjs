// The Rust server while developing (scripts/dev-rs.mjs): built with `cargo build` in server-rs, run, and built again
// and restarted when a file in server-rs/src changes. A build that fails prints its errors and leaves the server that
// runs as it is. Nothing opens a console window.
//
// (What runs is a copy of the built program, not cargo's own file: on Windows a running program's file can't be
// written, so the next build couldn't put the new one in place while the old one still serves.)
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { root } from "./ports.mjs";

const crate = path.join(root, "server-rs");
const win = process.platform === "win32";
const { version } = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

let child = null,
  building = false,
  again = false,
  timer = null,
  count = 0,
  stopped = false;

const targetDir = () => {
  const r = spawnSync("cargo", ["metadata", "--format-version", "1", "--no-deps"], {
    cwd: crate,
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
  });
  return r.status === 0 ? JSON.parse(r.stdout).target_directory : path.join(crate, "target");
};

/** `cargo build`, its output (and errors) on this console. Answers whether it built. */
const build = () =>
  new Promise((resolve) => {
    const c = spawn("cargo", ["build"], {
      cwd: crate,
      env: { ...process.env, ARCHMARSHAL_VERSION: version },
      stdio: "inherit",
      windowsHide: true,
    });
    c.on("error", (e) => (console.error(`cargo didn't start: ${e.message}`), resolve(false)));
    c.on("exit", (code) => resolve(code === 0));
  });

/** Ends the server with everything it started: its process tree on Windows, its process group elsewhere. */
function kill(c) {
  if (!c || c.exitCode !== null || c.signalCode !== null) return Promise.resolve();
  const gone = new Promise((resolve) => c.once("exit", resolve));
  if (win) spawnSync("taskkill", ["/T", "/F", "/PID", String(c.pid)], { stdio: "ignore", windowsHide: true });
  else {
    try {
      process.kill(-c.pid, "SIGTERM");
    } catch {
      c.kill("SIGTERM");
    }
    setTimeout(() => {
      try {
        process.kill(-c.pid, "SIGKILL");
      } catch {
        /* gone */
      }
    }, 5000).unref();
  }
  return gone;
}

async function start(env, args) {
  const built = path.join(targetDir(), "debug", win ? "archmarshal.exe" : "archmarshal");
  const runDir = path.join(path.dirname(built), "dev-rs");
  fs.mkdirSync(runDir, { recursive: true });
  // (A new name each time: the old copy may take a moment to let go of its file after it's ended.)
  for (const f of fs.readdirSync(runDir))
    try {
      fs.rmSync(path.join(runDir, f), { force: true });
    } catch {
      /* still held: next time */
    }
  const exe = path.join(runDir, `archmarshal-${process.pid}-${++count}${win ? ".exe" : ""}`);
  fs.copyFileSync(built, exe);
  const c = spawn(exe, args, { cwd: root, env, stdio: "inherit", windowsHide: true, detached: !win });
  c.on("exit", (code, signal) => {
    if (child === c && !stopped)
      console.log(`\n[dev-rs] The server ended (${signal || code}); it starts again on the next change.`);
  });
  child = c;
}

async function rebuild(env, args) {
  if (building) return void (again = true);
  building = true;
  console.log(`\n[dev-rs] Building the server…`);
  const ok = await build();
  if (ok && !stopped) {
    await kill(child);
    await start(env, args);
    console.log(`[dev-rs] Server started (port ${env.PORT}).`);
  } else if (!ok)
    console.log(child ? "[dev-rs] The build failed: the server that runs stays." : "[dev-rs] The build failed.");
  building = false;
  if (again && !stopped) {
    again = false;
    rebuild(env, args);
  }
}

/** Builds and starts the server, then watches server-rs/src (and Cargo.toml) and does it again after a change. */
export function runServer(env, args = []) {
  rebuild(env, args);
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(() => rebuild(env, args), 300);
  };
  fs.watch(path.join(crate, "src"), { recursive: true }, later);
  fs.watch(path.join(crate, "Cargo.toml"), later);
}

export async function stopServer() {
  stopped = true;
  clearTimeout(timer);
  await kill(child);
}
