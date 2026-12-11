// Packages Archmarshal for this computer's system, for the release (.github/workflows/release.yml):
//   npm run package  ->  release/  (Windows: portable zip, and release/win for the installer; macOS: .app zip; Linux: tar.gz)
// What's made: the program (a copy of Node with packaging/launcher.cjs baked in, a "single executable application")
// and beside it the app folder: the server as one file (server.mjs), the built page (dist), packaging/start.cjs, and
// the few packages that can't go into one file because they bring programs of their own (the terminal, voice input).
// It runs `npm run build` first.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import * as esbuild from "esbuild";

const ROOT = path.resolve(import.meta.dirname, "..");
const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const OUT = path.join(ROOT, "release"), WORK = path.join(OUT, "work"), APP = path.join(WORK, "app");
const win = process.platform === "win32";
const plat = { win32: "windows", darwin: "macos", linux: "linux" }[process.platform] || process.platform;
const arch = process.arch === "arm64" ? "arm64" : "x64";
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: "inherit", cwd: WORK, shell: win && /^(npm|npx)$/.test(cmd), ...opts });
/** Packages left out of server.mjs: they load programs of their own (.node files, onnxruntime). */
const EXTERNAL = ["@lydell/node-pty", "@huggingface/transformers"];

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(APP, { recursive: true });
run("npm", ["run", "build"], { cwd: ROOT });

// 1. The server as one ES module (with `require` for the CommonJS packages bundled into it).
await esbuild.build({
  entryPoints: [path.join(ROOT, "server/main.ts")], outfile: path.join(APP, "server.mjs"),
  bundle: true, platform: "node", format: "esm", target: "node22", minify: true, logLevel: "warning", external: EXTERNAL,
  define: { __APP_VERSION__: JSON.stringify(version) },
  banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' },
});
fs.cpSync(path.join(ROOT, "dist"), path.join(APP, "dist"), { recursive: true });
fs.copyFileSync(path.join(ROOT, "packaging/start.cjs"), path.join(APP, "start.cjs"));

// 2. The packages left out, at the versions this folder has, installed for this system.
const deps = Object.fromEntries(EXTERNAL.map((n) => [n, JSON.parse(fs.readFileSync(path.join(ROOT, "node_modules", n, "package.json"), "utf8")).version]));
fs.writeFileSync(path.join(APP, "package.json"), JSON.stringify({ name: "archmarshal-app", version, private: true, type: "module", dependencies: deps }, null, 2));
run("npm", ["install", "--omit=dev", "--no-audit", "--no-fund", "--no-package-lock"], { cwd: APP });
// onnxruntime brings its programs for every system (and on Linux the graphics card ones, which are huge): only this one's.
const ort = path.join(APP, "node_modules/onnxruntime-node/bin");
if (fs.existsSync(ort)) {
  for (const napi of fs.readdirSync(ort)) {
    for (const p of fs.readdirSync(path.join(ort, napi))) {
      if (p !== process.platform) { fs.rmSync(path.join(ort, napi, p), { recursive: true, force: true }); continue; }
      for (const a of fs.readdirSync(path.join(ort, napi, p))) if (a !== process.arch) fs.rmSync(path.join(ort, napi, p, a), { recursive: true, force: true });
    }
  }
  for (const f of fs.readdirSync(ort, { recursive: true })) if (/providers_(cuda|tensorrt)/.test(f)) fs.rmSync(path.join(ort, f), { force: true });
}
// The browser's onnxruntime (transformers.js in Node uses onnxruntime-node), types and source maps aren't needed to run.
for (const p of ["onnxruntime-web", "@types"]) fs.rmSync(path.join(APP, "node_modules", p), { recursive: true, force: true });
for (const f of fs.readdirSync(path.join(APP, "node_modules"), { recursive: true })) if (/\.map$/.test(f)) fs.rmSync(path.join(APP, "node_modules", f), { force: true });

// 3. The program: a copy of Node with the launcher injected.
fs.copyFileSync(path.join(ROOT, "packaging/launcher.cjs"), path.join(WORK, "launcher.cjs"));
fs.writeFileSync(path.join(WORK, "sea-config.json"), JSON.stringify({ main: "launcher.cjs", output: "sea.blob", disableExperimentalSEAWarning: true }));
run(process.execPath, ["--experimental-sea-config", "sea-config.json"]);
const exe = path.join(WORK, win ? "Archmarshal.exe" : "archmarshal");
fs.copyFileSync(process.execPath, exe);
fs.chmodSync(exe, 0o755);
if (win) {
  const { rcedit } = await import("rcedit");
  await rcedit(exe, {
    icon: path.join(ROOT, "packaging/icon.ico"), "file-version": version, "product-version": version,
    "version-string": { ProductName: "Archmarshal", FileDescription: "Archmarshal", CompanyName: "Archmarshal", OriginalFilename: "Archmarshal.exe" },
  });
}
if (process.platform === "darwin") run("codesign", ["--remove-signature", exe]);
const { inject } = await import("postject");
await inject(exe, "NODE_SEA_BLOB", fs.readFileSync(path.join(WORK, "sea.blob")), {
  sentinelFuse: "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2",
  ...(process.platform === "darwin" ? { machoSegmentName: "NODE_SEA" } : {}),
});

// 4. Put together for the system.
const base = `Archmarshal-${version}-${plat}-${arch}`;
const readme = (where) => `Archmarshal ${version}\n\nStart it by double-clicking it: it opens in a window of its own (Edge, Chrome or Chromium in app mode;\n`
  + `else your browser), and quits when that window is closed and no chat is working.\n\n${where}\n`
  + "More: https://github.com/notetuwu/archmarshal\n";

if (win) {
  // No console window: mark the program as a GUI one (PE header subsystem 3 -> 2).
  const buf = fs.readFileSync(exe), pe = buf.readUInt32LE(0x3c);
  buf.writeUInt16LE(2, pe + 4 + 20 + 68);
  fs.writeFileSync(exe, buf);
  // What the installer installs (packaging/archmarshal.iss).
  const forSetup = path.join(OUT, "win");
  fs.mkdirSync(forSetup, { recursive: true });
  fs.copyFileSync(exe, path.join(forSetup, "Archmarshal.exe"));
  fs.cpSync(APP, path.join(forSetup, "app"), { recursive: true });
  // Portable: the "data" folder next to the program makes it keep everything there.
  const dir = path.join(WORK, "portable", "Archmarshal");
  fs.mkdirSync(path.join(dir, "data"), { recursive: true });
  fs.copyFileSync(exe, path.join(dir, "Archmarshal.exe"));
  fs.cpSync(APP, path.join(dir, "app"), { recursive: true });
  fs.writeFileSync(path.join(dir, "README.txt"), readme("This is the portable copy: your chats and settings are kept in the \"data\" folder next to it, so the whole folder can be moved."));
  // (Windows' own tar writes zips, and unlike Compress-Archive it doesn't stumble over many files.)
  run(path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe"), ["-a", "-cf", path.join(OUT, `${base}-portable.zip`), "-C", path.dirname(dir), "Archmarshal"]);
} else if (process.platform === "darwin") {
  // A proper .app, so double-clicking doesn't open a Terminal. The program in MacOS, the app folder in Resources.
  const app = path.join(WORK, "Archmarshal.app"), contents = path.join(app, "Contents");
  fs.mkdirSync(path.join(contents, "MacOS"), { recursive: true });
  fs.mkdirSync(path.join(contents, "Resources"), { recursive: true });
  fs.copyFileSync(exe, path.join(contents, "MacOS", "archmarshal"));
  fs.cpSync(APP, path.join(contents, "Resources", "app"), { recursive: true });
  const iconset = path.join(WORK, "icon.iconset");
  fs.mkdirSync(iconset);
  for (const s of [16, 32, 128, 256, 512]) run("sips", ["-z", String(s), String(s), path.join(ROOT, "packaging/icon.png"), "--out", path.join(iconset, `icon_${s}x${s}.png`)], { stdio: "ignore" });
  run("iconutil", ["-c", "icns", iconset, "-o", path.join(contents, "Resources", "icon.icns")]);
  fs.writeFileSync(path.join(contents, "Info.plist"), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Archmarshal</string>
  <key>CFBundleDisplayName</key><string>Archmarshal</string>
  <key>CFBundleIdentifier</key><string>io.github.notetuwu.archmarshal</string>
  <key>CFBundleVersion</key><string>${version}</string>
  <key>CFBundleShortVersionString</key><string>${version}</string>
  <key>CFBundleExecutable</key><string>archmarshal</string>
  <key>CFBundleIconFile</key><string>icon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
</dict></plist>`);
  run("codesign", ["--force", "--deep", "--sign", "-", app]); // ad-hoc signature, required on Apple Silicon
  run("ditto", ["-c", "-k", "--keepParent", app, path.join(OUT, `${base}.zip`)]);
} else {
  const dir = path.join(WORK, "linux", "archmarshal");
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(exe, path.join(dir, "archmarshal"));
  fs.chmodSync(path.join(dir, "archmarshal"), 0o755);
  fs.cpSync(APP, path.join(dir, "app"), { recursive: true });
  fs.copyFileSync(path.join(ROOT, "packaging/icon.png"), path.join(dir, "icon.png"));
  fs.writeFileSync(path.join(dir, "README.txt"), readme("Your data is kept in ~/.local/share/archmarshal. To keep it next to the program instead (portable), create a folder named \"data\" here."));
  run("tar", ["-czf", path.join(OUT, `${base}.tar.gz`), "-C", path.dirname(dir), "archmarshal"]);
}

console.log(`\nDone: ${fs.readdirSync(OUT).filter((f) => f !== "work").join(", ")} in release/`);
