// When Archmarshal runs as the installed app (started by packaging/start.cjs, from the installer or a download): its
// version, its window (a Chromium browser in app mode with a profile of its own, else the default browser), and the
// note in the data folder that lets a second start find the running one and just open the window again. It quits when
// no page of it has been open for a while and no chat is working (one that is still working is waited for). Whether a
// page is open is told by the page itself (its connection to /api/runs/watch), not by the browser's process: Edge and
// Chrome hand a new window over to a process of their own, and the one started here ends at once.
// Parts: window.ts (the window and the default browser); here the version, the note for a second start, quitting and
// the routes.
import fs from "node:fs";
import path from "node:path";
import { pagesWatching, runStates } from "../runs";
import { DATA } from "../store";
import { openInBrowser, openWindow, renewWindow, setWindowPort } from "./window";

export { openInBrowser, openWindow } from "./window";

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
/** Quit after this long with no page open (a reload, or the window being opened again, takes a few seconds). */
const NO_PAGE_MS = 30_000;

/** Set by main.ts: stops the server, so an update's new version can take its port. */
let shutdown: () => Promise<void> = async () => {};
export const onShutdown = (fn: () => Promise<void>) => {
  shutdown = fn;
};
/** Stops the server, but never waits long: a connection that won't close must not hold up an update. */
export const stopServer = () => Promise.race([shutdown().catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);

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
  setWindowPort(at);
  if (!PACKAGED) return;
  try {
    fs.writeFileSync(RUNNING, JSON.stringify({ pid: process.pid, port: at, version: VERSION }));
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
