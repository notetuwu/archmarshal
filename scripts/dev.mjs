// `npm run dev`: finds free ports (other projects on this computer use the usual ones), starts the API on one
// (restarting it when a server file changes) and Vite for the page on another, told the API's port (vite.config.ts).
//
// The page's port is picked here rather than by Vite: Vite looks for a free port on "localhost", which can mean the
// IPv6 address, where a port looks free although another project (the trip planner on 5173) holds it on 127.0.0.1;
// the browser then opens that other project. So a port only counts as free when nothing listens on it on either
// address, and Vite is bound to 127.0.0.1 on exactly that port.
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const canListen = (port, host) =>
  new Promise((resolve) => {
    const s = net.createServer();
    // (No IPv6 on this computer: nothing can hold the port there either.)
    s.once("error", (e) => resolve(e.code === "EADDRNOTAVAIL" || e.code === "EAFNOSUPPORT"));
    s.listen(port, host, () => s.close(() => resolve(true)));
  });
async function free(from, taken = []) {
  for (let port = from; port < from + 500; port++) {
    if (!taken.includes(port) && (await canListen(port, "127.0.0.1")) && (await canListen(port, "::1"))) return port;
  }
  throw new Error(`No free port from ${from} on.`);
}

// Vite keeps a note of its running dev server (node_modules/.vite/lock) and refuses to start a second one. A note left
// by one that was ended without its say (a sign-out, a restart of the computer) stays, and when Windows has given its
// process number to one of its own services, Vite can't tell it's gone. A note whose address doesn't answer is old.
const locks = path.join(root, "node_modules", ".vite", "lock");
for (const name of fs.existsSync(locks) ? fs.readdirSync(locks) : []) {
  const file = path.join(locks, name);
  try {
    const url = JSON.parse(fs.readFileSync(file, "utf8")).urls?.local?.[0];
    const alive = url
      ? await fetch(url, { signal: AbortSignal.timeout(1500) }).then(
          () => true,
          () => false,
        )
      : true;
    if (!alive) fs.rmSync(file, { force: true });
  } catch {
    /* not a note of Vite's: left as it is */
  }
}

const api = await free(Number(process.env.API_PORT) || 8787);
const app = await free(api + 1);
const page = await free(Number(process.env.PORT) || 5180, [api, app]);
// Data of its own (data-dev/), so what's tried here never touches the chats, projects and loops of the copy that's used
// day to day (scripts/live.mjs, on the usual address with data/). It starts with that copy's settings and Google sign-in,
// but never starts or stops the model servers by itself, so the two don't fight over them. PORTAL_DATA=… overrides.
const dataDev = process.env.PORTAL_DATA || path.join(root, "data-dev");
if (!fs.existsSync(path.join(dataDev, "settings.json")) && fs.existsSync(path.join(root, "data", "settings.json"))) {
  fs.mkdirSync(dataDev, { recursive: true });
  const settings = JSON.parse(fs.readFileSync(path.join(root, "data", "settings.json"), "utf8"));
  settings.ai = { ...settings.ai, autoStart: { ollama: false, strata: false }, strataIdle: 0 };
  fs.writeFileSync(path.join(dataDev, "settings.json"), JSON.stringify(settings, null, 2));
  for (const file of ["google.json"])
    if (fs.existsSync(path.join(root, "data", file)))
      fs.copyFileSync(path.join(root, "data", file), path.join(dataDev, file));
  console.log(`Data for this dev copy: ${dataDev} (started from data/'s settings)`);
}
const env = { ...process.env, PORT: String(api), APP_PORT: String(app), API_PORT: String(api), PORTAL_DATA: dataDev };
const run = (script, args) =>
  spawn(process.execPath, [path.join(root, "node_modules", script), ...args], { cwd: root, env, stdio: "inherit" });

const children = [
  run("tsx/dist/cli.mjs", ["watch", "--clear-screen=false", "server/main.ts"]),
  run("vite/bin/vite.js", ["--host", "127.0.0.1", "--port", String(page), "--strictPort", ...process.argv.slice(2)]),
];
const stop = () => {
  for (const c of children) c.kill();
};
for (const c of children)
  c.on("exit", (code) => {
    stop();
    process.exit(code ?? 0);
  });
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
