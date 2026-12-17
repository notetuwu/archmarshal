// What every step of scripts/package.mjs shares: where things go, the version and system, and installing packages.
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
/** Packages left out of server.mjs: they load programs of their own (.node files, onnxruntime). The terminal's and
 *  what looks at the screen (server/own/screen.ts) come with the app; the voice engine's are a download (step 1). */
// (heic-decode: iPhone pictures, loaded by pictures.cjs at run time, server/drive/pictures-child.ts.)
export const WITH_APP = ["@lydell/node-pty", "node-screenshots", "sharp", "heic-decode"];
// (esbuild: only a copy run from source uses it, server/locked.ts.)
export const EXTERNAL = [...WITH_APP, "@huggingface/transformers", "onnxruntime-node", "esbuild"];
export const versionOf = (n) =>
  JSON.parse(fs.readFileSync(path.join(ROOT, "node_modules", n, "package.json"), "utf8")).version;
export const base = `Archmarshal-${version}-${plat}-${arch}`;
/** Installs packages, at the versions this folder has, into `dir` for this system; then leaves out what isn't needed to
 *  run here: onnxruntime's programs for other systems (and on Linux the graphics card ones, which are huge), the
 *  browser's onnxruntime (transformers.js in Node uses onnxruntime-node), types and source maps. */
export function install(dir, names) {
  fs.writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify(
      {
        name: `archmarshal-${path.basename(dir)}`,
        version,
        private: true,
        type: "module",
        dependencies: Object.fromEntries(names.map((n) => [n, versionOf(n)])),
      },
      null,
      2,
    ),
  );
  run("npm", ["install", "--omit=dev", "--no-audit", "--no-fund", "--no-package-lock"], { cwd: dir });
  const ort = path.join(dir, "node_modules/onnxruntime-node/bin");
  if (fs.existsSync(ort)) {
    for (const napi of fs.readdirSync(ort)) {
      for (const p of fs.readdirSync(path.join(ort, napi))) {
        if (p !== process.platform) {
          fs.rmSync(path.join(ort, napi, p), { recursive: true, force: true });
          continue;
        }
        for (const a of fs.readdirSync(path.join(ort, napi, p)))
          if (a !== process.arch) fs.rmSync(path.join(ort, napi, p, a), { recursive: true, force: true });
      }
    }
    for (const f of fs.readdirSync(ort, { recursive: true }))
      if (/providers_(cuda|tensorrt)/.test(f)) fs.rmSync(path.join(ort, f), { force: true });
  }
  // (Not run: sharp's WebAssembly build, a fallback for systems without its native one, which is there; 8.5 MB.)
  for (const p of ["onnxruntime-web", "@types", "@img/sharp-wasm32"])
    fs.rmSync(path.join(dir, "node_modules", p), { recursive: true, force: true });
  // (Source maps, and debug symbols (.pdb: node-pty's alone were 10.6 MB of its 12), are never read when it runs.)
  for (const f of fs.readdirSync(path.join(dir, "node_modules"), { recursive: true }))
    if (/\.(map|pdb)$/i.test(f)) fs.rmSync(path.join(dir, "node_modules", f), { force: true });
}
