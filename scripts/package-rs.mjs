// Packages Archmarshal with its Rust server (server-rs/) for this computer's system, into release/ with the same files
// and names as scripts/package.mjs (Windows: portable zip, release/win for the installer and the installer itself when
// Inno Setup is here; macOS: .app zip; Linux: tar.gz; each with its voice engine archive beside it).
//   node scripts/package-rs.mjs
// What's made: the Rust program (Archmarshal.exe / archmarshal) and beside it the app folder holding only the built
// page (app/dist; macOS: Contents/Resources/app/dist). The program finds the page there, and takes an app folder with
// the page beside it as the sign that it is the installed program. Nothing of Node goes in.
//
// The steps are in scripts/package-rs/: voice.mjs (1), program.mjs (2), setup.mjs (4). What's the same as for the
// Node release comes from scripts/package/: the paths and version (common.mjs) and the putting together (systems.mjs).
import fs from "node:fs";
import path from "node:path";
import { APP, OUT, ROOT, run, win } from "./package/common.mjs";
import { packLinux, packMac, packWindows } from "./package/systems.mjs";
import { buildProgram } from "./package-rs/program.mjs";
import { makeSetup } from "./package-rs/setup.mjs";
import { packVoiceRs } from "./package-rs/voice.mjs";

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(APP, { recursive: true });
run("npm", ["run", "build"], { cwd: ROOT });

// 1. The voice engine (its id and size are built into the program). 2. The program. 3. The app folder: the page.
const voice = packVoiceRs();
const exe = await buildProgram(voice);
fs.cpSync(path.join(ROOT, "dist"), path.join(APP, "dist"), { recursive: true });

// 4. Put together for the system.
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
