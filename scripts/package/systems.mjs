// Step 4 of packaging: the program and the app folder put together for the system (Windows, macOS, Linux).
import fs from "node:fs";
import path from "node:path";
import { APP, OUT, ROOT, WORK, base, run, version } from "./common.mjs";

const readme = (where) =>
  `Archmarshal ${version}\n\nStart it by double-clicking it: it opens in a window of its own (Edge, Chrome or Chromium in app mode;\n` +
  `else your browser), and quits when that window is closed and no chat is working.\n\n${where}\n` +
  "More: https://github.com/notetuwu/archmarshal\n";

export function packWindows(exe) {
  // No console window: mark the program as a GUI one (PE header subsystem 3 -> 2).
  const buf = fs.readFileSync(exe),
    pe = buf.readUInt32LE(0x3c);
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
  fs.writeFileSync(
    path.join(dir, "README.txt"),
    readme(
      'This is the portable copy: your chats and settings are kept in the "data" folder next to it, so the whole folder can be moved.',
    ),
  );
  // (Windows' own tar writes zips, and unlike Compress-Archive it doesn't stumble over many files.)
  run(path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe"), [
    "-a",
    "-cf",
    path.join(OUT, `${base}-portable.zip`),
    "-C",
    path.dirname(dir),
    "Archmarshal",
  ]);
}

export function packMac(exe) {
  // A proper .app, so double-clicking doesn't open a Terminal. The program in MacOS, the app folder in Resources.
  const app = path.join(WORK, "Archmarshal.app"),
    contents = path.join(app, "Contents");
  fs.mkdirSync(path.join(contents, "MacOS"), { recursive: true });
  fs.mkdirSync(path.join(contents, "Resources"), { recursive: true });
  fs.copyFileSync(exe, path.join(contents, "MacOS", "archmarshal"));
  fs.cpSync(APP, path.join(contents, "Resources", "app"), { recursive: true });
  const iconset = path.join(WORK, "icon.iconset");
  fs.mkdirSync(iconset);
  for (const s of [16, 32, 128, 256, 512])
    run(
      "sips",
      [
        "-z",
        String(s),
        String(s),
        path.join(ROOT, "packaging/icon.png"),
        "--out",
        path.join(iconset, `icon_${s}x${s}.png`),
      ],
      { stdio: "ignore" },
    );
  run("iconutil", ["-c", "icns", iconset, "-o", path.join(contents, "Resources", "icon.icns")]);
  fs.writeFileSync(
    path.join(contents, "Info.plist"),
    `<?xml version="1.0" encoding="UTF-8"?>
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
</dict></plist>`,
  );
  run("codesign", ["--force", "--deep", "--sign", "-", app]); // ad-hoc signature, required on Apple Silicon
  run("ditto", ["-c", "-k", "--keepParent", app, path.join(OUT, `${base}.zip`)]);
}

export function packLinux(exe) {
  const dir = path.join(WORK, "linux", "archmarshal");
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(exe, path.join(dir, "archmarshal"));
  fs.chmodSync(path.join(dir, "archmarshal"), 0o755);
  fs.cpSync(APP, path.join(dir, "app"), { recursive: true });
  fs.copyFileSync(path.join(ROOT, "packaging/icon.png"), path.join(dir, "icon.png"));
  fs.writeFileSync(
    path.join(dir, "README.txt"),
    readme(
      'Your data is kept in ~/.local/share/archmarshal. To keep it next to the program instead (portable), create a folder named "data" here.',
    ),
  );
  run("tar", ["-czf", path.join(OUT, `${base}.tar.gz`), "-C", path.dirname(dir), "archmarshal"]);
}
