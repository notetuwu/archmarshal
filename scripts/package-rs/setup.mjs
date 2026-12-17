// Step 4 on Windows: the installer, made by Inno Setup from release/win with packaging/archmarshal.iss, as the release
// workflow does after `npm run package`. Skipped (with a word) when Inno Setup isn't on this computer.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { ROOT, run, version } from "../package/common.mjs";

function iscc() {
  try {
    const found = execFileSync("where", ["iscc"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return found.split(/\r?\n/)[0].trim();
  } catch {
    for (const dir of [
      process.env["ProgramFiles(x86)"],
      process.env.ProgramFiles,
      process.env.LOCALAPPDATA + "\\Programs",
    ]) {
      const file = dir && path.join(dir, "Inno Setup 6", "ISCC.exe");
      if (file && fs.existsSync(file)) return file;
    }
  }
  return undefined;
}

export function makeSetup() {
  const exe = iscc();
  if (!exe) {
    console.warn("Inno Setup (iscc) isn't here: no installer made; release/win holds what it would install.");
    return;
  }
  run(exe, [`/DAppVersion=${version}`, path.join(ROOT, "packaging", "archmarshal.iss")], { cwd: ROOT });
}
