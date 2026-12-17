// The downloaded Prettier: installing it with npm, removing it, and what the page is told of the Prettiers there are.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { onPath } from "../editor/find";
import { Bad, DIR, isDir, WIN, type FormatInfo } from "./common";
import { downloaded, ownFrom, recent, versionOf } from "./which";
import { end, workers } from "./workers";

// ---- The download ----
let installing: Promise<void> | null = null;
let failed = "";
export function info(root?: string): FormatInfo {
  const pkg = downloaded();
  return {
    npm: !!onPath("npm", WIN ? [".cmd", ".exe"] : [""]),
    download: {
      ready: !!pkg,
      ...(pkg ? { version: versionOf(pkg) || undefined } : {}),
      ...(installing ? { installing: true } : {}),
      ...(failed && !installing ? { error: failed } : {}),
      size: 8,
    },
    ...(root
      ? {
          own: (() => {
            const p = ownFrom(root);
            return p ? versionOf(p) : null;
          })(),
        }
      : {}),
    folders: recent.filter(isDir).map((r) => {
      const p = ownFrom(r);
      return { root: r, own: p ? versionOf(p) : null };
    }),
  };
}
export function install(): Promise<void> {
  const npm = onPath("npm", WIN ? [".cmd", ".exe"] : [""]);
  if (!npm)
    throw new Bad(
      400,
      "Installing it needs npm, which comes with Node.js. Install Node.js from nodejs.org, then try again.",
    );
  if (installing) return installing;
  failed = "";
  installing = new Promise<void>((resolve, reject) => {
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(
      path.join(DIR, "package.json"),
      JSON.stringify(
        { name: "archmarshal-prettier", private: true, description: "Prettier, for Archmarshal's code editor" },
        null,
        2,
      ),
    );
    // (npm is a .cmd on Windows: run through the shell, with nothing but fixed words on its line.)
    const child = spawn(
      WIN ? "npm" : npm,
      ["install", "--no-audit", "--no-fund", "--no-package-lock", "--omit=dev", "--loglevel=error", "prettier@latest"],
      { cwd: DIR, shell: WIN, windowsHide: true, stdio: ["ignore", "ignore", "pipe"] },
    );
    let err = "";
    child.stderr!.on("data", (d) => {
      err = (err + d).slice(-2000);
    });
    child.on("error", (e) => reject(e));
    child.on("exit", (code) =>
      code === 0
        ? resolve()
        : reject(
            new Error(err.trim().split("\n").filter(Boolean).slice(-3).join(" ") || `npm stopped with code ${code}.`),
          ),
    );
  })
    .catch((e) => {
      failed = `It couldn't be installed: ${(e as Error).message}`;
    })
    .finally(() => {
      installing = null;
    });
  return installing;
}
export function remove() {
  if (installing) throw new Bad(409, "It's being installed right now.");
  const pkg = path.join(DIR, "node_modules", "prettier");
  for (const w of workers.values()) if (w.key.startsWith(`${pkg}@`)) end(w, "It was removed.");
  fs.rmSync(path.join(DIR, "node_modules"), { recursive: true, force: true });
  failed = "";
}
