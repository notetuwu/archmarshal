// Packages Archmarshal with its Rust server (server-rs/) for this computer's system, into release/ with the same files
// and names as scripts/package.mjs (Windows: portable zip, release/win for the installer and the installer itself when
// Inno Setup is here; macOS: .app zip; Linux: tar.gz). There is no voice engine archive any more: the program fetches
// onnxruntime from Microsoft's own release when a voice model is first downloaded (server-rs/src/voice/fetch.rs).
//   node scripts/package-rs.mjs
// What's made: the Rust program (Archmarshal.exe / archmarshal) and beside it the app folder holding only the built
// page (app/dist; macOS: Contents/Resources/app/dist). The program finds the page there, and takes an app folder with
// the page beside it as the sign that it is the installed program. Nothing of Node goes in.
//
// The steps are in scripts/package-rs/: program.mjs (1), setup.mjs (3). What's the same as for the
// Node release comes from scripts/package/: the paths and version (common.mjs) and the putting together (systems.mjs).
import fs from "node:fs";
import path from "node:path";
import { APP, OUT, ROOT, run, win } from "./package/common.mjs";
import { packLinux, packMac, packWindows } from "./package/systems.mjs";
import { buildProgram } from "./package-rs/program.mjs";
import { makeSetup } from "./package-rs/setup.mjs";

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
