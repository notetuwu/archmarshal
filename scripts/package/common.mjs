// What every step of scripts/package.mjs shares: where things go, the version and system, and running a command.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const ROOT = path.resolve(import.meta.dirname, "..", "..");
export const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
export const OUT = path.join(ROOT, "release"),
  WORK = path.join(OUT, "work"),
  APP = path.join(WORK, "app");
export const win = process.platform === "win32";
export const plat = { win32: "windows", darwin: "macos", linux: "linux" }[process.platform] || process.platform;
export const arch = process.arch === "arm64" ? "arm64" : "x64";
export const run = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { stdio: "inherit", cwd: WORK, shell: win && /^(npm|npx)$/.test(cmd), ...opts });
export const base = `Archmarshal-${version}-${plat}-${arch}`;
