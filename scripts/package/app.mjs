// Step 2 of packaging: the server as one file, the programs of the locked processes, the page and the app's packages.
import fs from "node:fs";
import path from "node:path";
import * as esbuild from "esbuild";
import { APP, EXTERNAL, ROOT, WITH_APP, install, version } from "./common.mjs";

// 2. The server as one ES module (with `require` for the CommonJS packages bundled into it).
export async function bundleApp(engineId, voiceArchive) {
  await esbuild.build({
    entryPoints: [path.join(ROOT, "server/main.ts")],
    outfile: path.join(APP, "server.mjs"),
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    minify: true,
    logLevel: "warning",
    external: EXTERNAL,
    define: {
      __APP_VERSION__: JSON.stringify(version),
      __VOICE_ENGINE__: JSON.stringify(engineId),
      __VOICE_ENGINE_SIZE__: String(fs.statSync(voiceArchive).size),
    },
    banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' },
  });
  // The programs that run in locked processes of their own (server/locked.ts).
  for (const [name, from] of [
    ["guest", "server/share/front-child.ts"],
    ["pictures", "server/drive/pictures-child.ts"],
  ]) {
    await esbuild.build({
      entryPoints: [path.join(ROOT, from)],
      outfile: path.join(APP, `${name}.cjs`),
      bundle: true,
      platform: "node",
      format: "cjs",
      target: "node22",
      minify: true,
      logLevel: "warning",
      external: EXTERNAL,
    });
  }
  fs.cpSync(path.join(ROOT, "dist"), path.join(APP, "dist"), { recursive: true });
  fs.copyFileSync(path.join(ROOT, "packaging/start.cjs"), path.join(APP, "start.cjs"));
  // The terminal's package and the screen's, installed for this system.
  install(APP, WITH_APP);
}
