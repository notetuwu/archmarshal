// Step 2 of packaging the Rust release: the program, built by cargo in server-rs with the version built in, then (on
// Windows) its icon and version information set as scripts/package/program.mjs does for the Node program.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { ROOT, WORK, run, version, win } from "../package/common.mjs";

export const CRATE = path.join(ROOT, "server-rs");

/** Where cargo puts what it builds (CARGO_TARGET_DIR and .cargo/config are honoured, as cargo itself reads them). */
export function targetDir() {
  const meta = execFileSync("cargo", ["metadata", "--format-version", "1", "--no-deps"], {
    cwd: CRATE,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  return JSON.parse(meta).target_directory;
}

// Answers the program's path, in the work folder, under the name the release gives it.
// (CARGO_BUILD_JOBS, when set, reaches cargo with the rest of the environment.)
export async function buildProgram(voice) {
  run("cargo", ["build", "--release"], {
    cwd: CRATE,
    env: {
      ...process.env,
      ARCHMARSHAL_VERSION: version,
      // The voice engine this version was built with, and how big its download is (as __VOICE_ENGINE__ in the Node one).
      ...(voice ? { ARCHMARSHAL_VOICE_ENGINE: voice.engineId, ARCHMARSHAL_VOICE_ENGINE_SIZE: String(voice.size) } : {}),
    },
  });
  const built = path.join(targetDir(), "release", win ? "archmarshal.exe" : "archmarshal");
  const exe = path.join(WORK, win ? "Archmarshal.exe" : "archmarshal");
  fs.copyFileSync(built, exe);
  fs.chmodSync(exe, 0o755);
  if (win) {
    const { rcedit } = await import("rcedit");
    await rcedit(exe, {
      icon: path.join(ROOT, "packaging/icon.ico"),
      "file-version": version,
      "product-version": version,
      "version-string": {
        ProductName: "Archmarshal",
        FileDescription: "Archmarshal",
        CompanyName: "Archmarshal",
        OriginalFilename: "Archmarshal.exe",
      },
    });
  }
  return exe;
}
