// What `npm run dev` (scripts/dev.mjs) does, with the Rust server (server-rs/) in place of the Node one: finds free
// ports, starts the server on one (built with cargo, and built again and restarted when a file in server-rs/src
// changes) and Vite for the page on another, told the server's port (vite.config.ts proxies /api to it).
//   node scripts/dev-rs.mjs [Vite's options]
// The steps are in scripts/dev-rs/: ports.mjs (ports, Vite's notes, the data folder), server.mjs (the server).
import { spawn } from "node:child_process";
import path from "node:path";
import { clearViteLocks, devData, free, root } from "./dev-rs/ports.mjs";
import { runServer, stopServer } from "./dev-rs/server.mjs";

await clearViteLocks();
const api = await free(Number(process.env.API_PORT) || 8787);
const app = await free(api + 1);
const page = await free(Number(process.env.PORT) || 5180, [api, app]);
const env = { ...process.env, PORT: String(api), APP_PORT: String(app), API_PORT: String(api), PORTAL_DATA: devData() };

runServer(env);
const vite = spawn(
  process.execPath,
  [
    path.join(root, "node_modules", "vite/bin/vite.js"),
    "--host",
    "127.0.0.1",
    "--port",
    String(page),
    "--strictPort",
    ...process.argv.slice(2),
  ],
  { cwd: root, env, stdio: "inherit", windowsHide: true },
);

let ending = false;
const stop = async (code = 0) => {
  if (ending) return;
  ending = true;
  vite.kill();
  await stopServer();
  process.exit(code);
};
vite.on("exit", (code) => stop(code ?? 0));
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
