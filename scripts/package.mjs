// Packages Archmarshal for this computer's system, for the release (.github/workflows/release.yml):
//   npm run package  ->  release/  (Windows: portable zip, and release/win for the installer; macOS: .app zip; Linux: tar.gz)
// What's made: the program (a copy of Node with packaging/launcher.cjs baked in, a "single executable application")
// and beside it the app folder: the server as one file (server.mjs), the built page (dist), packaging/start.cjs, and
// the packages that can't go into one file because they bring a program of their own (the terminal, looking at the screen). Beside the app, the
// voice engine (…-voice.zip or .tar.gz): onnxruntime and transformers.js, which voice input downloads when a model is
// first downloaded (server/voice/), so they aren't part of the app.
// It runs `npm run build` first.
//
// The steps are in scripts/package/: common.mjs (paths, version, installing packages), voice.mjs (1), app.mjs (2),
// program.mjs (3), systems.mjs (4).
import fs from "node:fs";
import { APP, OUT, ROOT, run, win } from "./package/common.mjs";
import { bundleApp } from "./package/app.mjs";
import { makeProgram } from "./package/program.mjs";
import { packLinux, packMac, packWindows } from "./package/systems.mjs";
import { packVoice } from "./package/voice.mjs";

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(APP, { recursive: true });
run("npm", ["run", "build"], { cwd: ROOT });

// 1. The voice engine. 2. The server, the page and the app's packages. 3. The program.
const { engineId, voiceArchive } = packVoice();
await bundleApp(engineId, voiceArchive);
const exe = await makeProgram();

// 4. Put together for the system.
if (win) packWindows(exe);
else if (process.platform === "darwin") packMac(exe);
else packLinux(exe);

console.log(
  `\nDone: ${fs
    .readdirSync(OUT)
    .filter((f) => f !== "work")
    .join(", ")} in release/`,
);
