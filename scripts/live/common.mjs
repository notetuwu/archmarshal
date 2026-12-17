// What every part of scripts/live.mjs shares: where things are, the state kept in data/live.json, and small helpers.
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";

export const root = path.resolve(import.meta.dirname, "..", "..");
export const live = path.resolve(root, "..", "archmarshal-live");
export const data = path.join(root, "data");
export const state = path.join(data, "live.json");
export const PORT = Number(process.env.LIVE_PORT) || 5180;
export const win = process.platform === "win32";

export const run = (cmd, args, cwd = root, quiet = false) =>
  execFileSync(cmd, args, {
    cwd,
    stdio: quiet ? "pipe" : "inherit",
    windowsHide: true,
    shell: win && /^(npm|npx)$/.test(cmd),
    encoding: "utf8",
  });
export const read = () => {
  try {
    return JSON.parse(fs.readFileSync(state, "utf8"));
  } catch {
    return {};
  }
};
export const write = (s) => fs.writeFileSync(state, JSON.stringify(s, null, 2));
export const alive = (pid) => {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
export const free = (port) =>
  new Promise((ok) => {
    const s = net.createServer();
    s.once("error", () => ok(false));
    s.listen(port, "127.0.0.1", () => s.close(() => ok(true)));
  });
export const answers = async () => {
  try {
    return (await fetch(`http://127.0.0.1:${PORT}/api/settings`, { signal: AbortSignal.timeout(2000) })).ok;
  } catch {
    return false;
  }
};
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** This script's entry (what the Rebuild button runs, and what a rebuild apart starts again). */
export const self = path.join(root, "scripts", "live.mjs");
/** The built copy's lock file, as a hash: packages are installed again only when it changed. */
export const lockHash = () =>
  crypto
    .createHash("sha1")
    .update(fs.readFileSync(path.join(live, "package-lock.json")))
    .digest("hex");
