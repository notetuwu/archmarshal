// When Archmarshal runs as the installed app (started by packaging/start.cjs, from the installer or a download): its
// version, its window (a Chromium browser in app mode with a profile of its own, else the default browser), and the
// note in the data folder that lets a second start find the running one and just open the window again. It quits when
// its window is closed and no chat is working (one that is still working is waited for).
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { runStates } from "./runs";
import { DATA } from "./store";

declare const __APP_VERSION__: string | undefined;

/** Started as the installed app (packaging/start.cjs sets it). */
export const PACKAGED = process.env.ARCHMARSHAL_PACKAGED === "1";
/** Where the installed app is: the folder with the program and its app folder. */
export const HOME = process.env.ARCHMARSHAL_HOME || "";
/** The version: built in when packaged (scripts/package.mjs), else package.json's. */
export const VERSION: string = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : (() => {
  try { return JSON.parse(fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8")).version; } catch { return "dev"; }
})();

const RUNNING = path.join(DATA, "running.json");
let port = 0, window: ChildProcess | null = null;

/** Set by main.ts: stops the server, so an update's new version can take its port. */
let shutdown: () => Promise<void> = async () => {};
export const onShutdown = (fn: () => Promise<void>) => { shutdown = fn; };
/** Stops the server, but never waits long: a connection that won't close must not hold up an update. */
export const stopServer = () => Promise.race([shutdown().catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);

function browsers(): string[] {
  if (process.platform === "win32") {
    return ["Microsoft\\Edge\\Application\\msedge.exe", "Google\\Chrome\\Application\\chrome.exe", "BraveSoftware\\Brave-Browser\\Application\\brave.exe", "Chromium\\Application\\chrome.exe"]
      .flatMap((exe) => [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA].filter(Boolean).map((base) => path.join(base!, exe)));
  }
  if (process.platform === "darwin") {
    return ["Google Chrome", "Microsoft Edge", "Chromium", "Brave Browser"].flatMap((n) => [`/Applications/${n}.app/Contents/MacOS/${n}`, `${process.env.HOME}/Applications/${n}.app/Contents/MacOS/${n}`]);
  }
  return ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "brave-browser"].flatMap((n) => {
    try { return [execFileSync("which", [n], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim()]; } catch { return []; }
  });
}

/** Opens the window (again): one of its own when there's a Chromium browser, else a tab of the default browser. */
export function openWindow() {
  if (!port) return;
  const url = `http://127.0.0.1:${port}/`;
  const browser = browsers().find((p) => fs.existsSync(p));
  if (browser) {
    const child = spawn(browser, [`--app=${url}`, `--user-data-dir=${path.join(DATA, "window")}`, "--no-first-run", "--no-default-browser-check", "--window-size=1500,950"], { stdio: "ignore", detached: true });
    child.unref();
    child.once("error", () => openInBrowser(url));
    // The first start of the profile is the window's process; a later one hands over to it and ends at once.
    if (!window || window.exitCode !== null) { window = child; child.once("exit", windowClosed); }
    return;
  }
  openInBrowser(url);
}

function openInBrowser(url: string) {
  const [cmd, args] = process.platform === "win32" ? ["explorer.exe", [url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  spawn(cmd, args as string[], { stdio: "ignore", detached: true }).unref();
}

/** The window was closed: quit, once no chat is working (one may be closed while the window is away for a moment). */
function windowClosed() {
  window = null;
  const check = () => {
    if (window) return; // opened again
    if (runStates().some((r) => r.state === "working" || r.state === "waiting")) { setTimeout(check, 30_000).unref(); return; }
    console.log("The window was closed: quitting.");
    void stopServer().then(() => process.exit(0));
  };
  setTimeout(check, 1500).unref();
}

/** The server listens: note where (for a second start), and open the window unless started without one. */
export function started(at: number) {
  port = at;
  if (!PACKAGED) return;
  try { fs.writeFileSync(RUNNING, JSON.stringify({ pid: process.pid, port, version: VERSION })); } catch { /* only a second start misses it */ }
  const forget = () => { try { if (JSON.parse(fs.readFileSync(RUNNING, "utf8")).pid === process.pid) fs.rmSync(RUNNING, { force: true }); } catch { /* gone */ } };
  process.once("exit", forget);
  if (!process.argv.includes("--no-window")) openWindow();
}

/** POST /api/desktop/window: a second start asks the running one to open its window. */
export function handleDesktop(method: string, p: string, reply: (status: number, body: unknown) => void): boolean {
  if (p === "/api/desktop/window" && method === "POST") {
    if (!PACKAGED) { reply(400, { error: "Only the installed app has a window of its own." }); return true; }
    openWindow();
    reply(200, { ok: true });
    return true;
  }
  return false;
}
