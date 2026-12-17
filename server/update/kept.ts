// What updates keep and how this copy can be updated: update.json (check by itself? which version ran last), the
// installer or portable copy or app bundle this is, and the release file that fits it.
import fs from "node:fs";
import path from "node:path";
import { compareVersions, type UpdateMode } from "../../shared/update";
import { HOME, PACKAGED, VERSION } from "../desktop";
import { DATA } from "../store";

export const REPO = "notetuwu/archmarshal";
export const UA = `Archmarshal/${VERSION}`;
export const SETTINGS = path.join(DATA, "update.json");
/** Written by the swap script when an update couldn't be put in place (the version before was started again). */
export const FAILED = path.join(DATA, "logs", "update-failed.txt");
export const NAME = process.platform === "win32" ? "Archmarshal.exe" : "archmarshal";

/** update.json: whether to check by itself, and the version that ran last (to know when it was updated). */
export interface Kept {
  auto?: boolean;
  seenVersion?: string;
}
export const kept = (): Kept => {
  try {
    return JSON.parse(fs.readFileSync(SETTINGS, "utf8")) || {};
  } catch {
    return {};
  }
};
export const keep = (change: Kept) => {
  try {
    fs.writeFileSync(SETTINGS, JSON.stringify({ ...kept(), ...change }));
  } catch {
    /* said again next time */
  }
};
export const auto = (): boolean => kept().auto !== false;
// (The first start of a newer version: what's new is shown once, in Settings → Updates. A first start ever shows nothing.)
export let updatedFrom: string | undefined;
if (PACKAGED) {
  const seen = kept().seenVersion;
  if (seen && compareVersions(VERSION, seen) > 0) updatedFrom = seen;
  if (seen !== VERSION) keep({ seenVersion: VERSION });
}
export const writable = (dir: string) => {
  try {
    fs.accessSync(dir, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
};
/** The .app the running macOS app is in, or null. */
export const macBundle = () => HOME.match(/^(.*\.app)\/Contents\/MacOS\/?$/)?.[1] || null;

export function updateMode(): UpdateMode {
  if (!PACKAGED || !HOME) return "manual";
  if (process.platform === "win32")
    return fs.existsSync(path.join(HOME, "unins000.exe")) ? "installer" : writable(HOME) ? "portable" : "manual";
  if (process.platform === "darwin") {
    // Started from where it was downloaded without moving it, macOS runs a read-only copy (App Translocation).
    const app = macBundle();
    return app && !app.includes("/AppTranslocation/") && writable(path.dirname(app)) ? "mac" : "manual";
  }
  return writable(HOME) && writable(path.dirname(HOME)) ? "linux" : "manual";
}

export const suffix = (mode: UpdateMode) => {
  const arch = process.arch === "arm64" ? "arm64" : "x64";
  return {
    installer: "-windows-x64-setup.exe",
    portable: "-windows-x64-portable.zip",
    mac: `-macos-${arch}.zip`,
    linux: `-linux-${arch}.tar.gz`,
    manual: "",
  }[mode];
};

/** What's new after an update was shown: not again. */
export function seenUpdate() {
  updatedFrom = undefined;
}
