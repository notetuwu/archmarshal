// The installed app's window: a Chromium browser in app mode with a profile of its own (set up so it behaves), else a
// tab of the default browser; and opening an address in the default browser.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { closeOwnWindow, openOnWindows } from "../browser-open";
import { DATA } from "../store";

/** The port the server listens on (set when it starts: until then there's no window to open). */
let port = 0;
export const setWindowPort = (at: number) => {
  port = at;
};

function browsers(): string[] {
  if (process.platform === "win32") {
    return [
      "Microsoft\\Edge\\Application\\msedge.exe",
      "Google\\Chrome\\Application\\chrome.exe",
      "BraveSoftware\\Brave-Browser\\Application\\brave.exe",
      "Chromium\\Application\\chrome.exe",
    ].flatMap((exe) =>
      [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA]
        .filter(Boolean)
        .map((base) => path.join(base!, exe)),
    );
  }
  if (process.platform === "darwin") {
    return ["Google Chrome", "Microsoft Edge", "Chromium", "Brave Browser"].flatMap((n) => [
      `/Applications/${n}.app/Contents/MacOS/${n}`,
      `${process.env.HOME}/Applications/${n}.app/Contents/MacOS/${n}`,
    ]);
  }
  return [
    "google-chrome",
    "google-chrome-stable",
    "chromium",
    "chromium-browser",
    "microsoft-edge",
    "brave-browser",
  ].flatMap((n) => {
    try {
      return [execFileSync("which", [n], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim()];
    } catch {
      return [];
    }
  });
}

/** Opens the window (again): one of its own when there's a Chromium browser, else a tab of the default browser. */
export function openWindow() {
  if (!port) return;
  const url = `http://127.0.0.1:${port}/`;
  const browser = browsers().find((p) => fs.existsSync(p));
  if (browser) {
    windowPrefs();
    const child = spawn(
      browser,
      [
        `--app=${url}`,
        `--user-data-dir=${PROFILE}`,
        "--no-first-run",
        "--no-default-browser-check",
        "--window-size=1500,950",
      ],
      { stdio: "ignore", detached: true },
    );
    child.unref();
    child.once("error", () => void openInBrowser(url).catch(() => {}));
    return;
  }
  void openInBrowser(url).catch((e) => console.error("The browser couldn't be opened:", (e as Error).message));
}

const PROFILE = path.join(DATA, "window"),
  PREFS = path.join(PROFILE, "Default", "Preferences");
const readPrefs = () => JSON.parse(fs.readFileSync(PREFS, "utf8"));
/** The window's own profile, set before it starts: no mini menu over selected text (Edge's bar with copy and search,
 *  which popped up on every double-click). An Edge that runs keeps its own copy and writes over this one. */
function windowPrefs() {
  try {
    // (One that's there but can't be read is left alone: written over, the profile's other settings would be lost.)
    const prefs: any = fs.existsSync(PREFS) ? readPrefs() : {};
    if (prefs?.edge_quick_search?.show_mini_menu === false) return;
    prefs.edge_quick_search = { ...(prefs.edge_quick_search || {}), show_mini_menu: false };
    fs.mkdirSync(path.dirname(PREFS), { recursive: true });
    fs.writeFileSync(PREFS, JSON.stringify(prefs));
  } catch {
    /* the window opens as it is */
  }
}

/** After an update the window that was open stays (it only loads the new page), so what's set when it starts never
 *  reached it: when its profile lacks that, it's closed and opened again, once. */
export async function renewWindow() {
  if (process.platform !== "win32") return;
  try {
    if (readPrefs()?.edge_quick_search?.show_mini_menu === false) return;
  } catch {
    return;
  }
  try {
    if ((await closeOwnWindow(PROFILE)) === "closed") {
      console.log("The window is opened again, for settings it takes only when it starts.");
      openWindow();
    }
  } catch (e) {
    console.error("The window couldn't be opened again:", (e as Error).message);
  }
}

/** Opens an address in the default browser; fails when it couldn't be. */
export async function openInBrowser(url: string): Promise<void> {
  if (process.platform === "win32") {
    await openOnWindows(url, PROFILE);
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const child = spawn(process.platform === "darwin" ? "open" : "xdg-open", [url], {
      stdio: "ignore",
      detached: true,
    });
    child.once("error", reject);
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });
}
