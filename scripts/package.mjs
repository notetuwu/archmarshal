// Packages Archmarshal for this computer's system, for the release (.github/workflows/release.yml):
//   npm run package  ->  release/  (Windows: portable zip, release/win for the installer, and the installer itself when
//   Inno Setup is here; macOS: .app zip; Linux: tar.gz)
// What's made: the Rust program (Archmarshal.exe / archmarshal, built from server/) and beside it the app folder holding
// only the built page (app/dist; macOS: Contents/Resources/app/dist). The program finds the page there, and takes an
// app folder with the page beside it as the sign that it is the installed program. Nothing of Node goes in: the program
// fetches onnxruntime from Microsoft's own release when a voice model is first downloaded (server/src/voice/fetch.rs).
// It runs `npm run build` first.
//
// The steps are in scripts/package/: common.mjs (paths, version), program.mjs (1), systems.mjs (3), setup.mjs (3, the
// installer on Windows).
import fs from "node:fs";
import path from "node:path";
import { APP, OUT, ROOT, run, win } from "./package/common.mjs";
import { packLinux, packMac, packWindows } from "./package/systems.mjs";
import { buildProgram } from "./package/program.mjs";
import { makeSetup } from "./package/setup.mjs";

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(APP, { recursive: true });
run("npm", ["run", "build"], { cwd: ROOT });

// 1. The program. 2. The app folder: the page.
const exe = await buildProgram();
fs.cpSync(path.join(ROOT, "dist"), path.join(APP, "dist"), { recursive: true });

// 3. Put together for the system.
if (win) {
  packWindows(exe);
  makeSetup();
} else if (process.platform === "darwin") packMac(exe);
else packLinux(exe);

console.log(
  `\nDone: ${fs
    .readdirSync(OUT)
    .filter((f) => f !== "work")
    .join(", ")} in release/`,
);
