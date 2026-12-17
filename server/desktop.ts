// When Archmarshal runs as the installed app (started by packaging/start.cjs, from the installer or a download): its
// version, its window (a Chromium browser in app mode with a profile of its own, else the default browser), and the
// note in the data folder that lets a second start find the running one and just open the window again. It quits when
// no page of it has been open for a while and no chat is working (one that is still working is waited for). Whether a
// page is open is told by the page itself (its connection to /api/runs/watch), not by the browser's process: Edge and
// Chrome hand a new window over to a process of their own, and the one started here ends at once.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { closeOwnWindow, openOnWindows } from "./browser-open";
import { pagesWatching, runStates } from "./runs";
import { DATA } from "./store";

declare const __APP_VERSION__: string | undefined;

/** Started as the installed app (packaging/start.cjs sets it). */
export const PACKAGED = process.env.ARCHMARSHAL_PACKAGED === "1";
/** Where the installed app is: the folder with the program and its app folder. */
export const HOME = process.env.ARCHMARSHAL_HOME || "";
/** The version: built in when packaged (scripts/package.mjs), else package.json's. */
export const VERSION: string =
  typeof __APP_VERSION__ === "string"
    ? __APP_VERSION__
    : (() => {
        try {
          return JSON.parse(fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8")).version;
        } catch {
          return "dev";
        }
      })();

const RUNNING = path.join(DATA, "running.json");
let port = 0;
/** Quit after this long with no page open (a reload, or the window being opened again, takes a few seconds). */
const NO_PAGE_MS = 30_000;

/** Set by main.ts: stops the server, so an update's new version can take its port. */
let shutdown: () => Promise<void> = async () => {};
export const onShutdown = (fn: () => Promise<void>) => {
  shutdown = fn;
};
/** Stops the server, but never waits long: a connection that won't close must not hold up an update. */
export const stopServer = () => Promise.race([shutdown().catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);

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
async function renewWindow() {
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

/** Quits once no page has been open for NO_PAGE_MS and no chat is working. Before the first page comes, it waits
 *  longer: a browser started for the first time takes a while. */
function quitWhenClosed() {
  const began = Date.now();
  let seen = false,
    lastPage = Date.now();
  setInterval(() => {
    if (pagesWatching() > 0) {
      seen = true;
      lastPage = Date.now();
      return;
    }
    if (Date.now() - lastPage < (seen ? NO_PAGE_MS : Math.max(NO_PAGE_MS, 120_000 - (Date.now() - began)))) return;
    if (runStates().some((r) => r.state === "working" || r.state === "waiting")) return;
    console.log("No window has been open for a while: quitting.");
    void stopServer().then(() => process.exit(0));
  }, 5_000).unref();
}

/** The server listens: note where (for a second start), and open the window unless started without one. */
export function started(at: number) {
  port = at;
  if (!PACKAGED) return;
  try {
    fs.writeFileSync(RUNNING, JSON.stringify({ pid: process.pid, port, version: VERSION }));
  } catch {
    /* only a second start misses it */
  }
  const forget = () => {
    try {
      if (JSON.parse(fs.readFileSync(RUNNING, "utf8")).pid === process.pid) fs.rmSync(RUNNING, { force: true });
    } catch {
      /* gone */
    }
  };
  process.once("exit", forget);
  if (!process.argv.includes("--no-window")) openWindow();
  else void renewWindow();
  quitWhenClosed();
}

/** An address that may go to the default browser: http or https only, written out whole (never a file or a program). */
export function outsideLink(u: unknown): string | null {
  if (typeof u !== "string" || u.length > 30_000) return null;
  try {
    const x = new URL(u);
    return x.protocol === "http:" || x.protocol === "https:" ? x.href : null;
  } catch {
    return null;
  }
}

/** GET /api/desktop: whether this is the installed app's window, whose links go to the default browser.
 *  POST /api/desktop/window: a second start asks the running one to open its window.
 *  POST /api/desktop/open { url }: the installed window's link, opened in the default browser (where the person's
 *  accounts are signed in), not in a pop-up of the window's own Edge profile. Only this computer's own page asks. */
export function handleDesktop(
  method: string,
  p: string,
  reply: (status: number, body: unknown) => void,
  body: () => Promise<any>,
  local: boolean,
): boolean | Promise<boolean> {
  if (p === "/api/desktop" && method === "GET") {
    reply(200, { packaged: PACKAGED });
    return true;
  }
  if (p === "/api/desktop/open" && method === "POST") {
    return body().then(async (b) => {
      const url = outsideLink(b?.url);
      if (!PACKAGED || !local) reply(400, { error: "Only the installed app's window opens links this way." });
      else if (!url) reply(400, { error: "Only http and https links." });
      else {
        try {
          await openInBrowser(url);
          reply(200, { ok: true });
        } catch (e) {
          console.error("A link couldn't be opened:", (e as Error).message);
          reply(500, { error: (e as Error).message });
        }
      }
      return true;
    });
  }
  if (p === "/api/desktop/window" && method === "POST") {
    if (!PACKAGED) {
      reply(400, { error: "Only the installed app has a window of its own." });
      return true;
    }
    openWindow();
    reply(200, { ok: true });
    return true;
  }
  return false;
}
