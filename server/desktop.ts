// When Archmarshal runs as the installed app (started by packaging/start.cjs, from the installer or a download): its
// version, its window (a Chromium browser in app mode with a profile of its own, else the default browser), and the
// note in the data folder that lets a second start find the running one and just open the window again. It quits when
// no page of it has been open for a while and no chat is working (one that is still working is waited for). Whether a
// page is open is told by the page itself (its connection to /api/runs/watch), not by the browser's process: Edge and
// Chrome hand a new window over to a process of their own, and the one started here ends at once.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pagesWatching, runStates } from "./runs";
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
let port = 0;
/** Quit after this long with no page open (a reload, or the window being opened again, takes a few seconds). */
const NO_PAGE_MS = 30_000;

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
    windowPrefs(path.join(DATA, "window"));
    const child = spawn(browser, [`--app=${url}`, `--user-data-dir=${path.join(DATA, "window")}`, "--no-first-run", "--no-default-browser-check", "--window-size=1500,950"], { stdio: "ignore", detached: true });
    child.unref();
    child.once("error", () => openInBrowser(url));
    return;
  }
  openInBrowser(url);
}

/** The window's own profile, set before it starts: no mini menu over selected text (Edge's search-and-Copilot bar,
 *  which popped up on every double-click). The settings page reads it from `edge_quick_search.show_mini_menu`, and one
 *  written here before the start is taken (tried 2026-12-16). While that Edge runs it keeps its own copy, so a window
 *  already open takes it the next time it's started. */
function windowPrefs(profile: string) {
  const file = path.join(profile, "Default", "Preferences");
  try {
    let prefs: any = {};
    // (One that's there but can't be read is left alone: written over, the profile's other settings would be lost.)
    if (fs.existsSync(file)) prefs = JSON.parse(fs.readFileSync(file, "utf8"));
    if (prefs?.edge_quick_search?.show_mini_menu === false) return;
    prefs.edge_quick_search = { ...(prefs.edge_quick_search || {}), show_mini_menu: false };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(prefs));
  } catch { /* the window opens as it is */ }
}

export function openInBrowser(url: string) {
  // (Windows: the URL handler, not explorer.exe, which opened a folder window for a long address such as Google's
  // sign-in, and not cmd's `start`, which reads & as the end of the command. No shell: the address goes as it is.)
  const [cmd, args] = process.platform === "win32" ? ["rundll32.exe", ["url.dll,FileProtocolHandler", url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  spawn(cmd, args as string[], { stdio: "ignore", detached: true, windowsHide: true }).unref();
  if (process.platform === "win32") bringBrowserForward();
}

// The browser got the link but stayed behind Archmarshal's window: Windows lets a program come forward only when the
// one in front hands it over, and the link comes from this server, in the background. So the default browser's window
// is brought forward right after (an Alt pressed and let go first is what Windows asks for). Tried 2026-12-16: Zen came
// forward with the new tab showing.
const FORWARD = String.raw`Add-Type -Namespace AM -Name U -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(System.IntPtr h);
[DllImport("user32.dll")] public static extern bool ShowWindow(System.IntPtr h, int n);
[DllImport("user32.dll")] public static extern bool IsIconic(System.IntPtr h);
[DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, System.UIntPtr e);
'@
$prog = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice' -ErrorAction SilentlyContinue).ProgId
$cmd = if ($prog) { (Get-ItemProperty -LiteralPath "Registry::HKEY_CLASSES_ROOT\$prog\shell\open\command" -ErrorAction SilentlyContinue).'(default)' }
$exe = if ($cmd -match '^\s*"([^"]+)"') { $matches[1] } elseif ($cmd) { ($cmd -split '\s+')[0] }
if (-not $exe) { exit }
$name = [IO.Path]::GetFileNameWithoutExtension($exe)
Start-Sleep -Milliseconds 500
for ($i = 0; $i -lt 20; $i++) { $w = Get-Process -Name $name -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1; if ($w) { break }; Start-Sleep -Milliseconds 250 }
if (-not $w) { exit }
$h = $w.MainWindowHandle
if ([AM.U]::IsIconic($h)) { [void][AM.U]::ShowWindow($h, 9) }
[AM.U]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero); [AM.U]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
[void][AM.U]::SetForegroundWindow($h)
`;
function bringBrowserForward() {
  const script = path.join(os.tmpdir(), "archmarshal-browser-forward.ps1");
  try { if (!fs.existsSync(script) || fs.readFileSync(script, "utf8") !== FORWARD) fs.writeFileSync(script, FORWARD); } catch { return; }
  spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", script], { stdio: "ignore", detached: true, windowsHide: true }).unref();
}

/** Quits once no page has been open for NO_PAGE_MS and no chat is working. Before the first page comes, it waits
 *  longer: a browser started for the first time takes a while. */
function quitWhenClosed() {
  const began = Date.now();
  let seen = false, lastPage = Date.now();
  setInterval(() => {
    if (pagesWatching() > 0) { seen = true; lastPage = Date.now(); return; }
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
  try { fs.writeFileSync(RUNNING, JSON.stringify({ pid: process.pid, port, version: VERSION })); } catch { /* only a second start misses it */ }
  const forget = () => { try { if (JSON.parse(fs.readFileSync(RUNNING, "utf8")).pid === process.pid) fs.rmSync(RUNNING, { force: true }); } catch { /* gone */ } };
  process.once("exit", forget);
  if (!process.argv.includes("--no-window")) openWindow();
  quitWhenClosed();
}

/** An address that may go to the default browser: http or https only, written out whole (never a file or a program). */
export function outsideLink(u: unknown): string | null {
  if (typeof u !== "string" || u.length > 8000) return null;
  try { const x = new URL(u); return x.protocol === "http:" || x.protocol === "https:" ? x.href : null; } catch { return null; }
}

/** GET /api/desktop: whether this is the installed app's window, whose links go to the default browser.
 *  POST /api/desktop/window: a second start asks the running one to open its window.
 *  POST /api/desktop/open { url }: the installed window's link, opened in the default browser (where the person's
 *  accounts are signed in), not in a pop-up of the window's own Edge profile. Only this computer's own page asks. */
export function handleDesktop(method: string, p: string, reply: (status: number, body: unknown) => void, body: () => Promise<any>, local: boolean): boolean | Promise<boolean> {
  if (p === "/api/desktop" && method === "GET") { reply(200, { packaged: PACKAGED }); return true; }
  if (p === "/api/desktop/open" && method === "POST") {
    return body().then((b) => {
      const url = outsideLink(b?.url);
      if (!PACKAGED || !local) reply(400, { error: "Only the installed app's window opens links this way." });
      else if (!url) reply(400, { error: "Only http and https links." });
      else { openInBrowser(url); reply(200, { ok: true }); }
      return true;
    });
  }
  if (p === "/api/desktop/window" && method === "POST") {
    if (!PACKAGED) { reply(400, { error: "Only the installed app has a window of its own." }); return true; }
    openWindow();
    reply(200, { ok: true });
    return true;
  }
  return false;
}
