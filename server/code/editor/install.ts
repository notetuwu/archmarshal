// Downloading the language servers with npm into data/lsp, removing them, and the list the page is shown.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { LspList, LspServerInfo } from "../../../shared/editor";
import { kitDir, onPath, ownIn, ready } from "./find";
import { running, stop } from "./running";
import { Bad, KITS, SERVERS, WIN } from "./servers";

// ---- Downloads ----
const installing = new Map<string, Promise<void>>();
const failed = new Map<string, string>();
export const versionIn = (dir: string, p: string) => {
  try {
    return `${p} ${JSON.parse(fs.readFileSync(path.join(dir, "node_modules", p, "package.json"), "utf8")).version}`;
  } catch {
    return p;
  }
};
export const versions = (kit: string) => KITS[kit].pkgs.map((p) => versionIn(kitDir(kit), p)).join(", ");
export function list(root?: string): LspList {
  return {
    npm: !!onPath("npm", WIN ? [".cmd", ".exe"] : [""]),
    servers: SERVERS.map((s): LspServerInfo => {
      const own = ownIn(s, root),
        kitReady = !!s.kit && ready(s),
        isReady = ready(s, root);
      return {
        id: s.id,
        name: s.name,
        exts: s.exts,
        source: s.kit ? "download" : "path",
        ready: isReady,
        ...(s.kit && installing.has(s.kit) ? { installing: true } : {}),
        ...(s.kit && failed.has(s.kit)
          ? { error: failed.get(s.kit) }
          : !s.kit && !isReady
            ? { error: `${s.cmd} isn't on the PATH.` }
            : {}),
        what: own
          ? `the folder's own ${versionIn(root!, "typescript")}`
          : s.kit
            ? kitReady
              ? versions(s.kit)
              : KITS[s.kit].pkgs.join(", ")
            : s.cmd!,
        ...(s.kit ? { size: KITS[s.kit].size } : {}),
      };
    }),
  };
}
export function install(id: string): Promise<void> {
  const s = SERVERS.find((x) => x.id === id);
  if (!s?.kit) throw new Bad(400, "That one isn't a download: install it yourself, so it's on the PATH.");
  const kit = s.kit,
    npm = onPath("npm", WIN ? [".cmd", ".exe"] : [""]);
  if (!npm)
    throw new Bad(
      400,
      "Installing it needs npm, which comes with Node.js. Install Node.js from nodejs.org, then try again.",
    );
  const was = installing.get(kit);
  if (was) return was;
  failed.delete(kit);
  const dir = kitDir(kit);
  const job = new Promise<void>((resolve, reject) => {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify(
        {
          name: `archmarshal-lsp-${kit}`,
          private: true,
          description: "A language server for Archmarshal's code editor",
        },
        null,
        2,
      ),
    );
    // (npm is a .cmd on Windows: run through the shell, with nothing but fixed words on its line.)
    const child = spawn(
      WIN ? "npm" : npm,
      [
        "install",
        "--no-audit",
        "--no-fund",
        "--no-package-lock",
        "--omit=dev",
        "--loglevel=error",
        ...KITS[kit].pkgs.map((p) => `${p}@latest`),
      ],
      { cwd: dir, shell: WIN, windowsHide: true, stdio: ["ignore", "ignore", "pipe"] },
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
      failed.set(kit, `It couldn't be installed: ${(e as Error).message}`);
    })
    .finally(() => installing.delete(kit));
  installing.set(kit, job);
  return job;
}
export function remove(id: string) {
  const s = SERVERS.find((x) => x.id === id);
  if (!s?.kit) throw new Bad(400, "That one isn't a download: it's a program of your own.");
  if (installing.has(s.kit)) throw new Bad(409, "It's being installed right now.");
  for (const r of running) if (r.server.kit === s.kit) stop(r);
  fs.rmSync(kitDir(s.kit), { recursive: true, force: true });
  failed.delete(s.kit);
}
