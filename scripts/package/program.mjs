// Step 3 of packaging: the program, a copy of Node with the launcher injected (a single executable application).
import fs from "node:fs";
import path from "node:path";
import { ROOT, WORK, run, version, win } from "./common.mjs";

// 3. The program: a copy of Node with the launcher injected.
// Answers the program's path.
export async function makeProgram() {
  fs.copyFileSync(path.join(ROOT, "packaging/launcher.cjs"), path.join(WORK, "launcher.cjs"));
  // execArgv: a young generation of at most 4 MB a half (Node's own is 16 on 64 bits). Under a page's steady requests
  // the server then sat at 124 MB, not 171, and answered as many (measured 2026-12-17); a 14 MB JSON parsed 20 times
  // took as long. (2 MB was a tenth slower at that.) Node 22.24 honours it; a Node that has no execArgv ignores it.
  fs.writeFileSync(
    path.join(WORK, "sea-config.json"),
    JSON.stringify({
      main: "launcher.cjs",
      output: "sea.blob",
      disableExperimentalSEAWarning: true,
      execArgv: ["--max-semi-space-size=4"],
    }),
  );
  run(process.execPath, ["--experimental-sea-config", "sea-config.json"]);
  const exe = path.join(WORK, win ? "Archmarshal.exe" : "archmarshal");
  fs.copyFileSync(process.execPath, exe);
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
  if (process.platform === "darwin") run("codesign", ["--remove-signature", exe]);
  const { inject } = await import("postject");
  await inject(exe, "NODE_SEA_BLOB", fs.readFileSync(path.join(WORK, "sea.blob")), {
    sentinelFuse: "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2",
    ...(process.platform === "darwin" ? { machoSegmentName: "NODE_SEA" } : {}),
  });
  return exe;
}
