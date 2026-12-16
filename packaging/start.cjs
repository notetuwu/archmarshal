// How the installed app starts (the program, packaging/launcher.cjs, hands over to this): it finds its data folder,
// asks a copy that already runs on it to open its window and leaves it at that, or else starts the server
// (server.mjs, built by scripts/package.mjs) in this process. Its output goes to logs/app.log in the data folder.
//   --no-window   start without opening the window (after an update: the open one reloads itself)
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const APP = __dirname;
const HOME = path.dirname(process.execPath);

/** Next to the program when there's a "data" folder there (the portable copy), else the system's place for it. */
function dataFolder() {
  const portable = path.join(HOME, "data");
  if (fs.existsSync(portable)) return portable;
  if (process.platform === "win32") return path.join(process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"), "Archmarshal");
  if (process.platform === "darwin") return path.join(os.homedir(), "Library", "Application Support", "Archmarshal");
  return path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share"), "archmarshal");
}

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

async function main() {
  const data = dataFolder();
  fs.mkdirSync(path.join(data, "logs"), { recursive: true });
  const noWindow = process.argv.includes("--no-window");

  // Already running on this data: its window, and done.
  try {
    const r = JSON.parse(fs.readFileSync(path.join(data, "running.json"), "utf8"));
    if (r.pid && r.pid !== process.pid && alive(r.pid)) {
      const res = await fetch(`http://127.0.0.1:${r.port}/api/desktop/window`, { method: "POST", signal: AbortSignal.timeout(5000) });
      if (res.ok || noWindow) process.exit(0);
    }
  } catch { /* none, or it doesn't answer: start */ }

  // No console (the Windows program has none, and one started from a shortcut has nowhere to write): a log instead.
  const log = fs.createWriteStream(path.join(data, "logs", "app.log"), { flags: "a" });
  const write = (stream) => (chunk, enc, cb) => { log.write(chunk); return typeof cb === "function" ? (cb(), true) : true; };
  process.stdout.write = write(process.stdout);
  process.stderr.write = write(process.stderr);
  console.log(`\n---- ${new Date().toISOString()} Archmarshal starting from ${HOME}`);
  process.on("uncaughtException", (e) => console.error("Uncaught:", e && e.stack || e));

  // (Not what a development copy started from the same shell would use.)
  for (const k of ["ARCHMARSHAL_LIVE", "APP_PORT", "API_PORT"]) delete process.env[k];
  process.env.PORTAL_DATA = data;
  process.env.ARCHMARSHAL_PACKAGED = "1";
  process.env.ARCHMARSHAL_HOME = HOME;
  // Its own port, not a PORT it inherited: started from a development copy's commands (or by an update's swap script
  // started from one) it came up on that copy's port, where its open window didn't look for it after an update.
  process.env.PORT = process.env.ARCHMARSHAL_PORT || "5190";
  // (Not in the app folder: whatever this starts inherits its working directory, and a process whose directory is a
  // folder keeps that folder from being moved — an update's swap script moves the app folder once this one has closed.
  // The page is found through PORTAL_DIST instead; the server itself serves it from there.)
  process.env.PORTAL_DIST = path.join(APP, "dist");
  process.chdir(HOME);
  if (!process.argv.includes("--prod")) process.argv.push("--prod");
  await import(pathToFileURL(path.join(APP, "server.mjs")).href);
}

/** Started as Node by the server itself (server/code/editor.ts: a language server, when there's no Node on the
 *  PATH; and whatever that one starts, as the setting is passed on; or forked): runs the script named after the program's own
 *  path, as `node script args…` would. Options for Node before the script (what a fork passes on) are left out. */
function runAsNode() {
  const args = process.argv.slice(1);
  if (args[0] === process.execPath) args.shift();
  while (args.length && args[0].startsWith("-")) args.shift();
  const script = path.resolve(args.shift() || "");
  process.argv = [process.execPath, script, ...args];
  if (/\.mjs$/i.test(script)) import(pathToFileURL(script).href).catch((e) => { console.error(e); process.exit(1); });
  else require("node:module").createRequire(script)(script);
}

// (Forked, with a channel to its parent: something of the server's ran `fork(script)`, which runs the program it is
// in, this one. node-pty does, for a helper, when a terminal closes on Windows; started as Archmarshal that came up as
// a whole second copy, in place of the one closing for an update.)
if (process.env.ARCHMARSHAL_AS_NODE === "1" || typeof process.send === "function") runAsNode();
else main().catch((e) => {
  try { fs.appendFileSync(path.join(dataFolder(), "logs", "app.log"), `Could not start: ${e && e.stack || e}\n`); } catch { /* nowhere to say it */ }
  process.exit(1);
});
