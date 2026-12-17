// A browser of its own for a code chat, so the model can look at what it builds: open a page, take a picture of it,
// click, type, read what's written and what the console says (the tools of code/mcp.ts; shared/loop.ts lists them).
//
// It is Microsoft Edge without a window (Chrome if there's no Edge), one per chat, started when first used and ended
// after three idle minutes, when asked (closeBrowser) and with the server. It is driven over the DevTools protocol on
// a port of its own, through Node's own WebSocket: nothing is installed for it. Only pages on this computer are
// opened (localhost, 127.0.0.1, a file in the chat's folders); a page that leads elsewhere is left again.
// Every call waits for the page to settle (nothing loading for a moment, five seconds at most) and none can hang:
// each step to the browser has its own time limit. Each start gets a new folder (its profile) and a port the browser
// picks itself, so other browsers and other copies of Archmarshal can't get in its way; when it can't be started, the
// model is told plainly that it's not its fault and not to try again (start).
import { type ChildProcess, execFile, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import zlib from "node:zlib";
import { DATA, readChat } from "../store";
import { isLocalUrl } from "./policy";
import { hidden, scopeOf } from "./scope";

const HOME = path.join(DATA, "code", "browser");
const IDLE = 3 * 60_000,
  WIDTH = 1280,
  HEIGHT = 800;
/** A picture's longest side and a whole page's height, at most (so a small local model can take it); and the size
 *  from which it's sent as a JPEG. */
const LONGEST = 1568,
  TALLEST = 4000,
  HEAVY = 1_500_000;

/** Something the model is told as it is (the page isn't there, the address isn't allowed): not a fault of ours. */
export class BrowserSays extends Error {}

interface Browser {
  /** `pid`: the browser's own process, which isn't always the one started (Edge can start itself anew and end the
   *  first, see start). */
  chatId: string;
  child: ChildProcess;
  pid: number;
  dir: string;
  ws: WebSocket;
  next: number;
  asks: Map<number, { done: (r: any) => void; fail: (e: Error) => void; timer: NodeJS.Timeout }>;
  /** Since the page opened: what its console said was wrong, and the requests that failed. */
  errors: string[];
  failed: string[];
  /** Requests under way (by id, with their address), and when the network last did anything. */
  loading: Map<string, string>;
  lastNet: number;
  /** The page's own request and what the server answered it (0: nothing yet, or a file). */
  doc: string;
  status: number;
  url: string;
  frame: string;
  onLoad: (() => void) | null;
  /** Messages the page put up (alert, confirm), which are answered for it. */
  dialogs: string[];
  width: number;
  height: number;
  idle?: NodeJS.Timeout;
  gone: boolean;
  /** One call at a time. */
  line: Promise<unknown>;
}
const browsers = new Map<string, Browser>(),
  starting = new Map<string, Promise<Browser>>();
/** The pages each chat opened lately, newest first. */
const opened = new Map<string, string[]>();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const short = (s: string, n = 300) => {
  const one = String(s).replace(/\s+/g, " ").trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
};

// ---- Starting and ending ---------------------------------------------------------------------------------------------

/** Edge, or Chrome: where it is on this computer ("" when neither is). */
function findBrowser(): string {
  const env = process.env,
    at: string[] = [];
  if (env.BROWSER_BIN) at.push(env.BROWSER_BIN);
  if (process.platform === "win32") {
    const tops = [env["ProgramFiles(x86)"], env.ProgramFiles, env.LOCALAPPDATA].filter((t): t is string => !!t);
    for (const t of tops) at.push(path.join(t, "Microsoft", "Edge", "Application", "msedge.exe"));
    for (const t of tops) at.push(path.join(t, "Google", "Chrome", "Application", "chrome.exe"));
  } else if (process.platform === "darwin")
    at.push(
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    );
  else
    at.push(
      "/usr/bin/microsoft-edge",
      "/usr/bin/microsoft-edge-stable",
      "/usr/bin/google-chrome",
      "/usr/bin/google-chrome-stable",
      "/usr/bin/chromium",
      "/usr/bin/chromium-browser",
    );
  return (
    at.find((f) => {
      try {
        return fs.statSync(f).isFile();
      } catch {
        return false;
      }
    }) || ""
  );
}

/** Ends a browser and its own processes, by its process id (never by name: other browsers run on this computer). */
function killTree(pid: number, sync = false) {
  if (!pid) return;
  try {
    process.kill(pid, 0);
  } catch {
    return;
  }
  try {
    if (process.platform === "win32") {
      if (sync)
        spawnSync("taskkill", ["/T", "/F", "/PID", String(pid)], { windowsHide: true, stdio: "ignore", timeout: 4000 });
      else
        spawn("taskkill", ["/T", "/F", "/PID", String(pid)], { windowsHide: true, stdio: "ignore" }).on("error", () => {
          try {
            process.kill(pid);
          } catch {
            /* gone */
          }
        });
    } else {
      try {
        process.kill(-pid, "SIGTERM");
      } catch {
        process.kill(pid, "SIGTERM");
      }
    }
  } catch {
    /* gone */
  }
}

/** The browsers (their main process, not its helpers) that run with one of these folders as their own: what started
 *  them may have lost them (see start). Only on Windows, where that happens; slow (a second or two), so only when
 *  something went wrong. The folders are this server's own, so these browsers are too. */
async function holdersOf(dirs: string[]): Promise<number[]> {
  if (process.platform !== "win32" || !dirs.length) return [];
  const want = dirs.map((d) => path.resolve(d).toLowerCase());
  const out = await new Promise<string>((done) =>
    execFile(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "Get-CimInstance Win32_Process -Filter \"Name='msedge.exe' OR Name='chrome.exe'\" | Where-Object { $_.CommandLine -and $_.CommandLine -notmatch '--type=' } | ForEach-Object { \"$($_.ProcessId)`t$($_.CommandLine)\" }",
      ],
      { windowsHide: true, encoding: "utf8", timeout: 15_000, maxBuffer: 8 << 20 },
      (_e, stdout) => done(String(stdout || "")),
    ),
  );
  const pids: number[] = [];
  for (const line of out.split(/\r?\n/)) {
    const [pid, cmd = ""] = line.split("\t"),
      low = cmd.toLowerCase();
    if (
      Number(pid) &&
      want.some(
        (d) =>
          [`${d}"`, `${d} `].some(
            (at) => low.includes(`--user-data-dir=${at}`) || low.includes(`--user-data-dir="${at}`),
          ) || low.endsWith(`--user-data-dir=${d}`),
      )
    )
      pids.push(Number(pid));
  }
  return pids;
}
/** A browser's own folder (its profile), taken away once the browser has let go of it. */
function clear(dir: string, tries = 5) {
  fs.rm(dir, { recursive: true, force: true, maxRetries: 2 }, (e) => {
    if (e && tries > 0) setTimeout(() => clear(dir, tries - 1), 1500).unref();
  });
}

function end(b: Browser, sync = false) {
  if (b.gone) return;
  b.gone = true;
  clearTimeout(b.idle);
  if (browsers.get(b.chatId) === b) browsers.delete(b.chatId);
  for (const a of b.asks.values()) {
    clearTimeout(a.timer);
    a.fail(new BrowserSays("The browser was closed."));
  }
  b.asks.clear();
  try {
    b.ws.close();
  } catch {
    /* gone */
  }
  killTree(b.pid, sync);
  if (!sync) setTimeout(() => clear(b.dir), 800).unref();
}
// With the server: none is left behind (the harness's own children are ended the same way, code/harness.ts).
process.once("exit", () => {
  for (const b of [...browsers.values()]) end(b, true);
});

/** Browsers left behind by a server that was cut off (their folder says which server started them): asked to close
 *  over their own port, and their folders taken away. Once, before the first is started here. */
let swept: Promise<void> | null = null;
function sweep(): Promise<void> {
  return (swept ||= (async () => {
    let names: string[] = [];
    try {
      names = fs.readdirSync(HOME);
    } catch {
      return;
    }
    const left = names
      .map((name) => path.join(HOME, name))
      .filter((dir) => {
        try {
          const owner = Number(fs.readFileSync(path.join(dir, "owner"), "utf8"));
          if (owner && owner !== process.pid) {
            try {
              process.kill(owner, 0);
              return false;
            } catch {
              /* that server is gone */
            }
          }
        } catch {
          /* no owner written: left over */
        }
        return true;
      });
    // (One that never said its port, or lost the server that started it, is ended by its process id.)
    if (left.length) for (const pid of await holdersOf(left)) killTree(pid);
    await Promise.all(
      left.map(async (dir) => {
        try {
          const port = Number(fs.readFileSync(path.join(dir, "DevToolsActivePort"), "utf8").split("\n")[0]);
          const v: any = port
            ? await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1500) }).then((r) =>
                r.json(),
              )
            : null;
          if (v?.webSocketDebuggerUrl && /Edg|Chrome/i.test(String(v.Browser))) {
            const ws = new WebSocket(v.webSocketDebuggerUrl);
            await new Promise<void>((done) => {
              ws.onopen = () => {
                ws.send(JSON.stringify({ id: 1, method: "Browser.close" }));
                setTimeout(done, 500);
              };
              ws.onerror = () => done();
              setTimeout(done, 2000);
            });
            try {
              ws.close();
            } catch {
              /* gone */
            }
          }
        } catch {
          /* not running any more */
        }
        clear(dir);
      }),
    );
    await sleep(300);
  })());
}

/** Why the browser couldn't be started lately, and when: for a while after, a call is told so at once instead of
 *  waiting for it to fail again. */
let broken: { why: string; at: number } | null = null;
const BROKEN_FOR = 5 * 60_000;
/** What the model is told when there's no browser: plainly not its fault, and not to fight it. */
const cannot = (why: string) =>
  new BrowserSays(
    `The browser can't be started here: ${why.replace(/^The /, "the ")} This is a fault on Archmarshal's side, not in your page or its server. Don't try again: another browser_open won't help, and don't end browser processes or delete their folders either. Check your work another way (fetch the page with curl and read its HTML, or run the project's build or tests), and tell the user that Archmarshal's browser didn't start.`,
  );

async function start(chatId: string): Promise<Browser> {
  const bin = findBrowser();
  if (!bin) throw cannot("neither Microsoft Edge nor Google Chrome was found on this computer.");
  if (broken && Date.now() - broken.at < BROKEN_FOR)
    throw cannot(
      `${broken.why} (That was at ${new Date(broken.at).toLocaleTimeString("en-GB")}; it's tried again from ${new Date(broken.at + BROKEN_FOR).toLocaleTimeString("en-GB")}.)`,
    );
  await sweep();
  // (Twice, each time in a folder of its own: what went wrong the first time may not the second.)
  let why = "";
  for (let i = 0; i < 2; i++) {
    try {
      const b = await launch(chatId, bin);
      broken = null;
      return b;
    } catch (e) {
      why = (e as Error).message;
    }
  }
  broken = { why, at: Date.now() };
  throw cannot(why);
}

/** Starts the browser and connects to its page. Throws why it couldn't, as one plain sentence. */
async function launch(chatId: string, bin: string): Promise<Browser> {
  const name = /msedge|microsoft.edge/i.test(bin)
    ? "Microsoft Edge"
    : /chrome/i.test(bin)
      ? "Google Chrome"
      : `The browser (${bin})`;
  // A folder of its own for each start: one a browser that was lost still holds can't stand in the way.
  const dir = path.join(HOME, `${chatId.replace(/[^\w-]/g, "_")}-${Date.now().toString(36)}`);
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "owner"), String(process.pid));
  } catch (e) {
    throw new Error(`its folder (${dir}) couldn't be made: ${(e as Error).message}.`);
  }
  // (Edge may start itself anew, to leave a compatibility layer of Windows behind, and end the process started here at
  // once: the browser then runs on without anyone knowing it. Told not to; and if it does all the same, it's found by
  // its folder, below.)
  const child = spawn(
    bin,
    [
      "--headless=new",
      "--disable-gpu",
      "--remote-debugging-port=0",
      `--user-data-dir=${dir}`,
      `--window-size=${WIDTH},${HEIGHT}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-sync",
      "--disable-background-networking",
      "--disable-component-update",
      "--mute-audio",
      "--disable-features=Translate,msEdgeFirstRunExperience,OptimizationHints",
      ...(name === "Microsoft Edge" ? ["--edge-skip-compat-layer-relaunch"] : []),
      "about:blank",
    ],
    { windowsHide: true, stdio: ["ignore", "ignore", "pipe"], detached: process.platform !== "win32" },
  );
  let said = "",
    failed = "",
    pid = 0,
    ended = 0;
  child.stderr?.on("data", (c) => {
    said = (said + c).slice(-4000);
  });
  child.once("error", (e) => {
    failed = `${name} couldn't be run (${e.message}).`;
  });
  child.once("exit", (code) => {
    ended = Date.now();
    if (code) failed = `${name} ended as soon as it started (exit code ${code})`;
  });
  const lastSaid = () => {
    const l = said
      .trim()
      .split("\n")
      .filter((x) => !/DevTools listening/.test(x))
      .pop();
    return l ? `: “${short(l, 200)}”` : "";
  };
  try {
    // The port it chose: written into its folder once it listens (and said on its error output). (Ended without a
    // fault: it started itself anew, and that one writes the port all the same.)
    let port = 0;
    for (let i = 0; i < 150 && !port && !failed && !(ended && Date.now() - ended > 10_000); i++) {
      await sleep(100);
      try {
        port = Number(fs.readFileSync(path.join(dir, "DevToolsActivePort"), "utf8").split("\n")[0]) || 0;
      } catch {
        /* not yet */
      }
      if (!port) port = Number(/DevTools listening on ws:\/\/[^:]+:(\d+)\//.exec(said)?.[1]) || 0;
    }
    if (failed) throw new Error(`${failed.replace(/\.$/, "")}${lastSaid()}.`);
    if (!port) throw new Error(`${name} didn't open its port for being driven within 15 seconds${lastSaid()}.`);
    // Its own process (the one started here, or the one it started in its place), so it can be ended.
    const v: any = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(3000) }).then(
      (r) => r.json(),
      () => null,
    );
    if (!v?.webSocketDebuggerUrl) throw new Error(`${name} started but doesn't answer on its port (${port}).`);
    pid =
      (await new Promise<number>((done) => {
        const ws = new WebSocket(v.webSocketDebuggerUrl),
          quit = (n: number) => {
            clearTimeout(t);
            try {
              ws.close();
            } catch {
              /* gone */
            }
            done(n);
          };
        const t = setTimeout(() => quit(0), 3000);
        ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: "SystemInfo.getProcessInfo" }));
        ws.onmessage = (m) => {
          try {
            quit(
              Number(JSON.parse(String(m.data)).result?.processInfo?.find((p: any) => p.type === "browser")?.id) || 0,
            );
          } catch {
            quit(0);
          }
        };
        ws.onerror = () => quit(0);
      })) || (child.exitCode === null ? child.pid || 0 : 0);
    let target: any = null;
    for (let i = 0; i < 40 && !target; i++) {
      const list: any = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(2000) }).then(
        (r) => r.json(),
        () => null,
      );
      target = Array.isArray(list) ? list.find((t) => t.type === "page" && t.webSocketDebuggerUrl) : null;
      if (!target) await sleep(150);
    }
    if (!target) throw new Error(`${name} started but has no page to show.`);
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise<void>((ok, no) => {
      const t = setTimeout(() => no(new Error(`${name} started but its page didn't answer.`)), 8000);
      ws.onopen = () => {
        clearTimeout(t);
        ok();
      };
      ws.onerror = () => {
        clearTimeout(t);
        no(new Error(`${name} started but its page couldn't be reached.`));
      };
    });
    const b: Browser = {
      chatId,
      child,
      pid,
      dir,
      ws,
      next: 0,
      asks: new Map(),
      errors: [],
      failed: [],
      loading: new Map(),
      lastNet: Date.now(),
      doc: "",
      status: 0,
      url: "about:blank",
      frame: String(target.id || ""),
      onLoad: null,
      dialogs: [],
      width: WIDTH,
      height: HEIGHT,
      gone: false,
      line: Promise.resolve(),
    };
    ws.onmessage = (m) => {
      let d: any;
      try {
        d = JSON.parse(String(m.data));
      } catch {
        return;
      }
      if (d.id) {
        const a = b.asks.get(d.id);
        if (a) {
          b.asks.delete(d.id);
          clearTimeout(a.timer);
          if (d.error) a.fail(new Error(String(d.error.message || "The browser refused.")));
          else a.done(d.result || {});
        }
      } else if (d.method) heard(b, d.method, d.params || {});
    };
    ws.onclose = () => end(b);
    if (pid === child.pid) child.once("exit", () => end(b));
    try {
      for (const domain of ["Page", "Runtime", "Network", "Log"]) await send(b, `${domain}.enable`);
      await send(b, "Emulation.setDeviceMetricsOverride", {
        width: WIDTH,
        height: HEIGHT,
        deviceScaleFactor: 1,
        mobile: false,
      });
    } catch (e) {
      end(b);
      throw new Error(`${name} started but didn't take its settings (${(e as Error).message}).`);
    }
    browsers.set(chatId, b);
    return b;
  } catch (e) {
    killTree(pid);
    killTree(child.pid || 0);
    // (One that started itself anew and was never heard from: found by its folder, which is this start's alone.)
    if (!pid) for (const lost of await holdersOf([dir])) killTree(lost);
    setTimeout(() => clear(dir), 800).unref();
    throw e;
  }
}

/** One step to the browser; its answer, or an error when none comes in time. */
function send(b: Browser, method: string, params: object = {}, ms = 10_000): Promise<any> {
  return new Promise((done, fail) => {
    if (b.gone) return fail(new BrowserSays("The browser was closed."));
    const id = ++b.next;
    const timer = setTimeout(() => {
      b.asks.delete(id);
      fail(new BrowserSays(`The browser didn't answer in time (${method}).`));
    }, ms);
    b.asks.set(id, { done, fail, timer });
    try {
      b.ws.send(JSON.stringify({ id, method, params }));
    } catch {
      clearTimeout(timer);
      b.asks.delete(id);
      fail(new BrowserSays("The browser was closed."));
    }
  });
}

/** What the browser says by itself: the page loaded, its console, its requests. */
function heard(b: Browser, method: string, p: any) {
  const note = (list: string[], line: string) => {
    if (list.length < 60 && !list.includes(line)) list.push(line);
  };
  if (method === "Page.loadEventFired") b.onLoad?.();
  else if (method === "Page.frameNavigated" && !p.frame?.parentId) {
    // (Another page: what the last one's console said is no longer about this one. What was said while this one's
    // own request ran stays.)
    b.url = String(p.frame.url || "");
    b.frame = String(p.frame.id || b.frame);
  } else if (method === "Page.javascriptDialogOpening") {
    note(b.dialogs, `${p.type || "alert"}: ${short(p.message || "", 200)}`);
    void send(b, "Page.handleJavaScriptDialog", { accept: true }).catch(() => {});
  } else if (method === "Runtime.consoleAPICalled" && (p.type === "error" || p.type === "assert")) {
    note(
      b.errors,
      short(
        (p.args || [])
          .map((a: any) =>
            a.value !== undefined
              ? typeof a.value === "string"
                ? a.value
                : JSON.stringify(a.value)
              : a.description || a.unserializableValue || "",
          )
          .join(" "),
      ),
    );
  } else if (method === "Runtime.exceptionThrown") {
    const d = p.exceptionDetails || {},
      at = d.url ? ` (${String(d.url).split("/").pop()}:${(d.lineNumber ?? 0) + 1})` : "";
    note(b.errors, short(`${String(d.exception?.description || d.text || "An error").split("\n")[0]}${at}`));
  } else if (method === "Log.entryAdded" && p.entry?.level === "error" && p.entry.source !== "network") {
    note(b.errors, short(`${p.entry.text}${p.entry.url ? ` (${String(p.entry.url).split("/").pop()})` : ""}`));
  } else if (method === "Network.requestWillBeSent") {
    // (The page's own request starts a new page: the last one's errors aren't about it.)
    if (p.type === "Document" && p.frameId === b.frame && !p.redirectResponse) {
      b.doc = p.requestId;
      b.status = 0;
      b.errors = [];
      b.failed = [];
      b.loading.clear();
    }
    // (A stream of events stays open for good: it isn't "still loading".)
    if (p.type !== "EventSource" && !/^(data|blob|about):/.test(p.request?.url || ""))
      b.loading.set(p.requestId, String(p.request?.url || ""));
    b.lastNet = Date.now();
  } else if (method === "Network.responseReceived") {
    const status = Number(p.response?.status) || 0;
    if (p.requestId === b.doc) b.status = status;
    // (A page without an icon of its own is no fault.)
    if (status >= 400 && !/\/favicon\.ico$/.test(String(p.response.url)))
      note(b.failed, `${status} ${short(p.response.url, 160)}`);
    if (p.type === "EventSource") b.loading.delete(p.requestId);
    b.lastNet = Date.now();
  } else if (method === "Network.loadingFinished" || method === "Network.loadingFailed") {
    const url = b.loading.get(p.requestId);
    b.loading.delete(p.requestId);
    b.lastNet = Date.now();
    if (method === "Network.loadingFailed" && !p.canceled && p.errorText !== "net::ERR_ABORTED" && url)
      note(
        b.failed,
        `${String(p.errorText || "failed")
          .replace(/^net::ERR_/, "")
          .toLowerCase()
          .replace(/_/g, " ")}: ${short(url, 160)}`,
      );
  }
}

/** Waits until the page has stopped loading things for a moment (five seconds at most). */
async function settle(b: Browser, max = 5000) {
  const t0 = Date.now();
  await sleep(120);
  while (Date.now() - t0 < max && !b.gone) {
    if (!b.loading.size && Date.now() - b.lastNet > 350) break;
    await sleep(80);
  }
  // (One more look at the screen, so what was just drawn is there.)
  await send(
    b,
    "Runtime.evaluate",
    {
      expression: "new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))",
      awaitPromise: true,
    },
    1500,
  ).catch(() => {});
}

/** The chat's browser, started if it isn't running. Each call sets its three idle minutes anew. */
async function get(chatId: string, make: boolean): Promise<Browser> {
  let b = browsers.get(chatId);
  if (!b || b.gone) {
    if (!make && broken && Date.now() - broken.at < BROKEN_FOR) throw cannot(broken.why);
    if (!make)
      throw new BrowserSays(
        'No page is open yet. Open one first with browser_open (for example browser_open {"url": "http://localhost:3000"}).',
      );
    let s = starting.get(chatId);
    if (!s) {
      s = start(chatId).finally(() => starting.delete(chatId));
      starting.set(chatId, s);
    }
    b = await s;
  }
  clearTimeout(b.idle);
  const mine = b;
  b.idle = setTimeout(() => end(mine), IDLE);
  b.idle.unref();
  return b;
}
/** Runs one call on the chat's browser, after the ones before it. */
function use<T>(chatId: string, make: boolean, run: (b: Browser) => Promise<T>): Promise<T> {
  return get(chatId, make).then((b) => {
    const mine = b.line.then(() => run(b));
    b.line = mine.catch(() => {});
    return mine;
  });
}

/** Ends that chat's browser. */
export function closeBrowser(chatId: string): void {
  const b = browsers.get(chatId);
  if (b) end(b);
}

/** The pages this chat's browser opened lately (newest first, without duplicates), so the loop can check them after a round. */
export function pagesOf(chatId: string): string[] {
  return [...(opened.get(chatId) || [])];
}

// ---- Which pages -----------------------------------------------------------------------------------------------------

/** The address as the browser takes it, when it may be opened: a page on this computer, or a file in the chat's
 *  folders (a path is taken as a file there). Throws what the model is told otherwise. */
function addressOf(chatId: string, said: string): string {
  let url = String(said || "").trim();
  if (!url) throw new BrowserSays("Say which page: its address, for example http://localhost:3000.");
  if (url === "about:blank") return url;
  const chat = readChat(chatId),
    folder = chat?.place?.path || chat?.code?.folder || "";
  const asFile = (file: string) => {
    if (!chat || !folder) throw new BrowserSays("This chat has no folder, so only pages at localhost can be opened.");
    const scope = scopeOf(chat, folder),
      full = path.resolve(folder, file);
    const inside = scope.roots.some((r) => {
      const rel = path.relative(path.resolve(r), full);
      return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
    });
    if (!inside) throw new BrowserSays(`Only files in this chat's folders can be opened, not ${full}.`);
    if (hidden(scope, full))
      throw new BrowserSays("That file is kept from you by the user's settings for this project.");
    if (!fs.existsSync(full)) throw new BrowserSays(`There is no file ${full}.`);
    return pathToFileURL(full).href;
  };
  if (/^file:/i.test(url)) {
    try {
      return asFile(fileURLToPath(url)) + (new URL(url).hash || "");
    } catch (e) {
      if (e instanceof BrowserSays) throw e;
      throw new BrowserSays(`That isn't a file address: ${short(url, 100)}`);
    }
  }
  // (A path: "index.html", "C:\…\page.html".)
  if (
    !/^[a-z][a-z0-9+.-]*:\/\//i.test(url) &&
    (/^[a-zA-Z]:[\\/]/.test(url) ||
      /^[.\\/]/.test(url) ||
      (/\.(html?|svg|pdf|png|jpe?g|gif|webp|txt|md)$/i.test(url) &&
        !/^(localhost|127\.|\[::1\])/i.test(url) &&
        !/:\d+/.test(url)))
  )
    return asFile(url);
  if (!/^[a-z][a-z0-9+.-]*:/i.test(url) || /^(localhost|127\.\d+\.\d+\.\d+):\d+/i.test(url)) url = `http://${url}`;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new BrowserSays(`That isn't an address: ${short(said, 100)}`);
  }
  if ((u.protocol !== "http:" && u.protocol !== "https:") || !isLocalUrl(u.href))
    throw new BrowserSays(
      `This browser only opens pages on this computer (http://localhost:…, http://127.0.0.1:…, or a file in this chat's folders), not ${u.host || u.protocol}. ${chat?.code?.allow === "loop" ? "Note what you needed from there with loop_note and go on without it." : "Tell the user if you need that page; they can open it themselves."}`,
    );
  return u.href;
}
const mayStay = (url: string) =>
  url === "about:blank" ||
  /^file:/i.test(url) ||
  (/^https?:/i.test(url) && isLocalUrl(url)) ||
  /^(chrome-error|data|blob):/i.test(url);

/** After a click or a key: a page that led away from this computer is left again. What to say of it ("" when it stayed). */
async function stayed(b: Browser): Promise<string> {
  if (mayStay(b.url)) return "";
  const where = (() => {
    try {
      return new URL(b.url).host;
    } catch {
      return b.url;
    }
  })();
  await send(b, "Page.navigate", { url: "about:blank" }).catch(() => {});
  await settle(b, 1500);
  return `That led to ${where}, which isn't on this computer: the browser left it again and shows an empty page now. Open your page again with browser_open.`;
}

// ---- What it does ----------------------------------------------------------------------------------------------------

const evaluate = async (b: Browser, expression: string, ms = 8000): Promise<any> => {
  const r = await send(b, "Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, ms);
  if (r.exceptionDetails)
    throw new Error(
      String(r.exceptionDetails.exception?.description || r.exceptionDetails.text || "The page's script failed").split(
        "\n",
      )[0],
    );
  return r.result?.value;
};
const titleOf = (b: Browser) =>
  evaluate(b, "document.title", 3000).then(
    (t) => short(String(t || ""), 120),
    () => "",
  );
/** What went wrong on the page since it opened, as lines for the model ("" when nothing did). */
function troubles(b: Browser, from = { errors: 0, failed: 0 }): string {
  const errors = b.errors.slice(from.errors),
    failed = b.failed.slice(from.failed),
    dialogs = b.dialogs.splice(0);
  return [
    errors.length
      ? `Console errors (${errors.length}):\n${errors
          .slice(0, 12)
          .map((e) => `- ${e}`)
          .join("\n")}${errors.length > 12 ? `\n- … and ${errors.length - 12} more (browser_console shows all)` : ""}`
      : "",
    failed.length
      ? `Requests that failed (${failed.length}):\n${failed
          .slice(0, 10)
          .map((e) => `- ${e}`)
          .join("\n")}${failed.length > 10 ? `\n- … and ${failed.length - 10} more` : ""}`
      : "",
    dialogs.length
      ? `The page put up ${dialogs.length === 1 ? "a message" : "messages"} (answered with OK):\n${dialogs.map((d) => `- ${d}`).join("\n")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export interface Opened {
  url: string;
  title: string;
  status: number;
  ms: number;
  loaded: boolean;
  why?: string;
  errors: string[];
  failed: string[];
}

async function openIn(b: Browser, url: string): Promise<Opened> {
  const t0 = Date.now();
  b.errors = [];
  b.failed = [];
  b.dialogs = [];
  b.status = 0;
  b.doc = "";
  b.loading.clear();
  const loaded = new Promise<void>((r) => {
    b.onLoad = r;
  });
  const nav = await send(b, "Page.navigate", { url }, 15_000);
  let why = "";
  if (nav.errorText) {
    why = /CONNECTION_REFUSED/.test(nav.errorText)
      ? "nothing answers at that address (is the server started, and on that port?)"
      : /NAME_NOT_RESOLVED/.test(nav.errorText)
        ? "that name isn't known"
        : /FILE_NOT_FOUND/.test(nav.errorText)
          ? "there is no such file"
          : /ABORTED/.test(nav.errorText)
            ? ""
            : String(nav.errorText)
                .replace(/^net::ERR_/, "")
                .toLowerCase()
                .replace(/_/g, " ");
  }
  if (!why) {
    const late = await Promise.race([loaded.then(() => false), sleep(15_000).then(() => true)]);
    if (late) why = "it was still loading after 15 seconds (shown as far as it got)";
    await settle(b);
  }
  b.onLoad = null;
  const failedToLoad = !!why && !/still loading/.test(why);
  return {
    url: b.url || url,
    title: failedToLoad ? "" : await titleOf(b),
    status: b.status,
    ms: Date.now() - t0,
    loaded: !failedToLoad,
    ...(why ? { why } : {}),
    errors: [...b.errors],
    failed: [...b.failed],
  };
}

/** Opens a page and says how that went. */
export function open(chatId: string, said: string): Promise<string> {
  const url = addressOf(chatId, said);
  return use(chatId, true, async (b) => {
    const r = await openIn(b, url);
    if (r.loaded && r.status < 400)
      opened.set(chatId, [url, ...(opened.get(chatId) || []).filter((u) => u !== url)].slice(0, 8));
    if (!r.loaded) return `The page didn't open: ${r.why}.`;
    const bad = r.status >= 400;
    return [
      `Opened ${r.url}${r.title ? `: “${r.title}”` : ""}. ${bad ? `The server answered ${r.status} (an error page).` : r.status && !/^file:/i.test(r.url) ? `The server answered ${r.status}; it` : "It"}${bad ? "" : ` loaded in ${r.ms} ms${r.why ? ` (${r.why})` : ""}.`}`,
      troubles(b) || "No errors in its console, and no request failed.",
      "Take a picture with browser_screenshot to see it, or read it with browser_text.",
    ].join("\n");
  });
}

export interface Shot {
  png: Buffer;
  image: Buffer;
  type: "image/png" | "image/jpeg";
  width: number;
  height: number;
  title: string;
  url: string;
  note: string;
}

async function shoot(b: Browser, full: boolean): Promise<Shot> {
  const m = await send(b, "Page.getLayoutMetrics");
  const view = m.cssVisualViewport || { clientWidth: b.width, clientHeight: b.height, pageX: 0, pageY: 0 },
    content = m.cssContentSize || { width: b.width, height: b.height };
  const whole = Math.ceil(content.height),
    w = Math.ceil(full ? Math.max(view.clientWidth, Math.min(content.width, 2400)) : view.clientWidth),
    h = Math.ceil(full ? Math.min(Math.max(whole, view.clientHeight), TALLEST) : view.clientHeight);
  const scale = Math.min(1, LONGEST / Math.max(w, h));
  const clip = { x: full ? 0 : view.pageX, y: full ? 0 : view.pageY, width: w, height: h, scale };
  const take = async (format: "png" | "jpeg") =>
    Buffer.from(
      (
        await send(
          b,
          "Page.captureScreenshot",
          { format, ...(format === "jpeg" ? { quality: 82 } : {}), clip, captureBeyondViewport: full },
          25_000,
        )
      ).data,
      "base64",
    );
  const png = await take("png"),
    heavy = png.length > HEAVY;
  const image = heavy ? await take("jpeg") : png;
  const note = full
    ? whole > TALLEST
      ? `the first ${TALLEST} of its ${whole} px in height`
      : `the whole page, ${w}×${h} px`
    : `what shows in the window, ${w}×${h} px${whole > h + 40 ? `, of a page ${whole} px high (scrolled to ${Math.round(view.pageY)}; "full": true takes all of it)` : ""}`;
  return {
    png,
    image,
    type: heavy ? "image/jpeg" : "image/png",
    width: Math.round(w * scale),
    height: Math.round(h * scale),
    title: await titleOf(b),
    url: b.url,
    note,
  };
}

/** A picture of the page as it is now (`full`: the whole page, not just what shows in the window), and a description
 *  of it made without looking (`look`, for a model that can't see pictures). */
export function screenshot(chatId: string, full = false): Promise<Shot & { look: string }> {
  return use(chatId, false, async (b) => {
    await settle(b, 2500);
    const shot = await shoot(b, full);
    return { ...shot, look: await lookAt(b).catch(() => "") };
  });
}

/** Finds what to click or type into, in the page. (Plain script in a string: what the server's own build adds to a
 *  function wouldn't be there in the page.) */
const FIND = String.raw`(function (want, sel, field) {
  const vis = (el) => { const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; const s = getComputedStyle(el); return s.visibility !== "hidden" && s.display !== "none" && s.opacity !== "0"; };
  const label = (el) => String(el.tagName === "SELECT" ? el.getAttribute("aria-label") || el.name || "" : el.innerText || el.value || el.getAttribute("aria-label") || el.placeholder || el.title || el.alt || "").replace(/\s+/g, " ").trim();
  const say = (el) => { const t = label(el); return "<" + el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + ">" + (t ? " “" + t.slice(0, 60) + "”" : ""); };
  const fieldWords = (el) => [el.placeholder, el.getAttribute("aria-label"), el.name, el.id, el.labels && [...el.labels].map((l) => l.innerText).join(" "), el.title].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  let el = null, others = [];
  if (sel) {
    try { el = document.querySelector(sel); } catch (e) { el = null; if (!field) return { error: "That isn't a selector the page understands: " + sel }; }
    if (!el && field) {
      // (For typing: the field's label or placeholder will do as well.)
      const q = sel.replace(/\s+/g, " ").trim().toLowerCase();
      const fields = [...document.querySelectorAll("input,textarea,select,[contenteditable=''],[contenteditable='true']")].filter(vis);
      el = fields.find((f) => fieldWords(f).toLowerCase() === q) || fields.find((f) => fieldWords(f).toLowerCase().includes(q)) || null;
      if (!el) return { error: "none", candidates: fields.map((f) => (fieldWords(f) || f.tagName.toLowerCase()).slice(0, 50)).slice(0, 20) };
    }
    if (!el) return { error: "Nothing on the page matches the selector " + sel + "." };
    if (!vis(el)) return { error: say(el) + " is on the page but can't be seen (hidden, or without a size)." };
  } else if (field) { el = document.activeElement; if (!el || el === document.body) return { error: "Nothing has the cursor: say which field (selector)." }; }
  else {
    const q = String(want).replace(/\s+/g, " ").trim().toLowerCase();
    const scored = [];
    for (const e of document.querySelectorAll("a,button,input,select,textarea,summary,label,[role],[onclick],[tabindex],li,td,th,span,div,h1,h2,h3,h4,p,img,svg")) {
      const t = label(e).toLowerCase();
      if (!t || t.length > 400 || !vis(e)) continue;
      let s = t === q ? 100 : t.startsWith(q) ? 60 : t.includes(q) ? 40 : 0;
      if (!s) continue;
      const role = e.getAttribute("role") || "";
      if (/^(A|BUTTON|INPUT|SELECT|SUMMARY|LABEL|TEXTAREA)$/.test(e.tagName) || /^(button|link|tab|menuitem|option|checkbox|radio|switch)$/.test(role) || e.onclick || getComputedStyle(e).cursor === "pointer") s += 30;
      s -= Math.min(25, Math.max(0, t.length - q.length) / 3);
      scored.push({ e, s });
    }
    scored.sort((a, b) => b.s - a.s || (a.e.contains(b.e) ? 1 : b.e.contains(a.e) ? -1 : 0));
    el = scored[0] ? scored[0].e : null;
    if (!el) {
      const offers = [...document.querySelectorAll("a,button,input[type=submit],input[type=button],[role=button],[role=tab],[role=link],summary")].filter(vis).map(label).filter(Boolean);
      return { error: "none", candidates: [...new Set(offers)].slice(0, 25) };
    }
    others = scored.slice(1, 6).filter((x) => x.s >= scored[0].s - 5 && !x.e.contains(el) && !el.contains(x.e)).slice(0, 3).map((x) => say(x.e));
  }
  el.scrollIntoView({ block: "center", inline: "center" });
  const r = el.getBoundingClientRect(), x = Math.min(Math.max(r.left + r.width / 2, 1), innerWidth - 1), y = Math.min(Math.max(r.top + r.height / 2, 1), innerHeight - 1);
  const top = document.elementFromPoint(x, y);
  const covered = top && top !== el && !el.contains(top) && !top.contains(el) ? say(top) : "";
  let kind = el.tagName === "SELECT" ? "select" : el.tagName === "INPUT" && /^(checkbox|radio|file|range|color|button|submit|reset|image)$/.test(el.type) ? el.type : el.isContentEditable ? "editable" : /^(INPUT|TEXTAREA)$/.test(el.tagName) ? "text" : "other";
  if (field) {
    window.__amField = el;
    if (kind === "text" || kind === "editable") { el.focus(); if (el.select) el.select(); else { const range = document.createRange(); range.selectNodeContents(el); const s = getSelection(); s.removeAllRanges(); s.addRange(range); } }
  }
  return { x, y, what: say(el), others, covered, disabled: !!el.disabled, kind, had: field && "value" in el ? String(el.value || "") : "" };
})`;

/** Clicks what shows this text (the best match among what can be seen), or what a selector names. */
export function click(chatId: string, o: { text?: string; selector?: string }): Promise<string> {
  const text = String(o.text || "").trim(),
    selector = String(o.selector || "").trim();
  if (!text && !selector)
    throw new BrowserSays('Say what to click: {"text": "Add"} (what\'s written on it) or {"selector": "#save"}.');
  return use(chatId, false, async (b) => {
    const hit = await evaluate(b, `${FIND}(${JSON.stringify(text)}, ${JSON.stringify(selector)}, false)`);
    if (hit?.error === "none")
      return `Nothing that can be seen on the page says “${short(text, 60)}”. ${hit.candidates?.length ? `What can be clicked there: ${hit.candidates.map((c: string) => `“${short(c, 40)}”`).join(", ")}.` : "Nothing on it looks clickable (browser_text shows what's written there)."}`;
    if (hit?.error) return hit.error;
    if (hit.disabled) return `${hit.what} is switched off (disabled): not clicked.`;
    const before = { errors: b.errors.length, failed: b.failed.length },
      was = b.url;
    const mouse = { x: hit.x, y: hit.y, button: "left", clickCount: 1 };
    await send(b, "Input.dispatchMouseEvent", { type: "mouseMoved", x: hit.x, y: hit.y });
    await send(b, "Input.dispatchMouseEvent", { type: "mousePressed", ...mouse });
    await send(b, "Input.dispatchMouseEvent", { type: "mouseReleased", ...mouse });
    await settle(b);
    const away = await stayed(b);
    if (away) return `Clicked ${hit.what}. ${away}`;
    return [
      `Clicked ${hit.what}.${hit.covered ? ` Mind: ${hit.covered} lies on top of it at that spot, so the click went to that.` : ""}${hit.others?.length ? ` (Others that matched as well: ${hit.others.join(", ")}; name it by a selector if this was the wrong one.)` : ""}`,
      b.url !== was ? `The page is now ${b.url}${await titleOf(b).then((t) => (t ? `: “${t}”` : ""))}.` : "",
      troubles(b, b.url !== was ? undefined : before),
    ]
      .filter(Boolean)
      .join("\n");
  });
}

/** Types into a field (a selector, or the field's label or placeholder), in place of what was in it. */
export function type(chatId: string, o: { selector?: string; text?: string; enter?: boolean }): Promise<string> {
  const selector = String(o.selector || "").trim(),
    text = String(o.text ?? "");
  return use(chatId, false, async (b) => {
    const hit = await evaluate(b, `${FIND}("", ${JSON.stringify(selector)}, true)`);
    if (hit?.error === "none")
      return `No field on the page matches “${short(selector, 60)}”. ${hit.candidates?.length ? `The fields there: ${hit.candidates.map((c: string) => `“${c}”`).join(", ")}.` : "There are no fields on it."}`;
    if (hit?.error) return hit.error;
    if (hit.disabled) return `${hit.what} is switched off (disabled): nothing typed.`;
    const before = { errors: b.errors.length, failed: b.failed.length },
      was = b.url;
    if (hit.kind === "select") {
      const picked = await evaluate(
        b,
        `(function (q) { const el = window.__amField, o = [...el.options].find((o) => o.text.trim().toLowerCase() === q || o.value.toLowerCase() === q) || [...el.options].find((o) => o.text.toLowerCase().includes(q)); if (!o) return { options: [...el.options].map((o) => o.text.trim()).slice(0, 30) }; el.value = o.value; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); return { picked: o.text.trim() }; })(${JSON.stringify(text.trim().toLowerCase())})`,
      );
      if (!picked?.picked)
        return `${hit.what} has no choice “${short(text, 60)}”. Its choices: ${(picked?.options || []).map((c: string) => `“${c}”`).join(", ")}.`;
      await settle(b);
      return [`Picked “${picked.picked}” in ${hit.what}.`, troubles(b, before)].filter(Boolean).join("\n");
    }
    if (hit.kind !== "text" && hit.kind !== "editable")
      return `${hit.what} isn't a field to type into${/checkbox|radio|button|submit/.test(hit.kind) ? ": click it instead (browser_click)" : ""}.`;
    if (text) await send(b, "Input.insertText", { text });
    else if (hit.had)
      for (const type of ["keyDown", "keyUp"])
        await send(b, "Input.dispatchKeyEvent", { type, key: "Delete", code: "Delete", windowsVirtualKeyCode: 46 });
    if (o.enter) {
      const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 };
      await send(b, "Input.dispatchKeyEvent", { type: "keyDown", ...key, text: "\r", unmodifiedText: "\r" });
      await send(b, "Input.dispatchKeyEvent", { type: "keyUp", ...key });
    }
    await settle(b);
    const away = await stayed(b);
    if (away) return `Typed into ${hit.what}. ${away}`;
    return [
      `Typed “${short(text, 80)}” into ${hit.what.replace(/ “.*”$/, "")}${o.enter ? " and pressed Enter" : ""}.`,
      b.url !== was ? `The page is now ${b.url}.` : "",
      troubles(b, b.url !== was ? undefined : before),
    ]
      .filter(Boolean)
      .join("\n");
  });
}

/** Scrolls: to the top, the bottom, a number of pixels from the top, or until what a selector names shows. */
export function scroll(chatId: string, to: unknown): Promise<string> {
  const said = typeof to === "number" ? to : String(to ?? "").trim();
  return use(chatId, false, async (b) => {
    const r = await evaluate(
      b,
      `(function (to) {
      const h = Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0);
      if (to === "top") scrollTo(0, 0); else if (to === "bottom") scrollTo(0, h);
      else if (typeof to === "number" || /^-?\\d+(px)?$/.test(to)) scrollTo(0, parseInt(to, 10));
      else { let el = null; try { el = document.querySelector(to); } catch (e) { return { error: "That isn't a selector the page understands: " + to }; } if (!el) return { error: "Nothing on the page matches " + to + "." }; el.scrollIntoView({ block: "start" }); }
      return { y: Math.round(scrollY), h: h, view: innerHeight };
    })(${JSON.stringify(said)})`,
    );
    if (r?.error) return `${r.error} Scroll to "top", "bottom", a number of pixels, or a selector.`;
    await settle(b, 2000);
    return r.h <= r.view + 2
      ? "The whole page already shows in the window: there is nothing to scroll."
      : `Scrolled: the window now shows ${r.y}–${r.y + r.view} of the page's ${r.h} px.`;
  });
}

/** What's written on the page, as a reader would take it in: headings, links, buttons and fields marked. */
const READ = String.raw`(function (max) {
  const out = [];
  const hiddenEl = (el) => { const s = getComputedStyle(el); return s.display === "none" || s.visibility === "hidden" || el.getAttribute("aria-hidden") === "true"; };
  const one = (s) => String(s || "").replace(/\s+/g, " ").trim();
  const walk = (node) => {
    if (node.nodeType === 3) { const t = node.nodeValue.replace(/\s+/g, " "); if (t.trim()) out.push(t); return; }
    if (node.nodeType !== 1) return;
    const tag = node.tagName;
    if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG|svg|HEAD|IFRAME|CANVAS|VIDEO|AUDIO)$/.test(tag) || hiddenEl(node)) return;
    if (/^H[1-6]$/.test(tag)) { out.push("\n\n" + "#".repeat(Number(tag[1])) + " " + one(node.innerText) + "\n"); return; }
    if (tag === "A") { const t = one(node.innerText) || one(node.getAttribute("aria-label")) || (node.querySelector("img") ? "picture" : ""); if (t) out.push(" [link: " + t + "] "); return; }
    if (tag === "BUTTON" || node.getAttribute("role") === "button" || (tag === "INPUT" && /^(button|submit|reset)$/.test(node.type))) { out.push(" [button: " + (one(node.innerText || node.value) || one(node.getAttribute("aria-label")) || one(node.title) || "no words") + (node.disabled ? ", off" : "") + "] "); return; }
    if (tag === "INPUT" || tag === "TEXTAREA") {
      const name = one(node.placeholder) || one(node.getAttribute("aria-label")) || one(node.labels && node.labels[0] && node.labels[0].innerText) || node.name || node.id || node.type;
      if (node.type === "hidden") return;
      if (node.type === "checkbox" || node.type === "radio") out.push(" [" + node.type + ": " + name + (node.checked ? ", ticked" : "") + "] ");
      else out.push(" [field: " + name + (node.value && node.type !== "password" ? " = “" + one(node.value).slice(0, 80) + "”" : "") + "] ");
      return;
    }
    if (tag === "SELECT") { const o = node.options[node.selectedIndex]; out.push(" [choice: " + (one(node.getAttribute("aria-label")) || node.name || node.id || "") + " = “" + one(o && o.text) + "” of " + node.options.length + "] "); return; }
    if (tag === "IMG") { out.push(" [picture" + (one(node.alt) ? ": " + one(node.alt) : "") + (node.complete && !node.naturalWidth ? ", broken" : "") + "] "); return; }
    if (tag === "BR") { out.push("\n"); return; }
    const d = getComputedStyle(node).display, block = !/^inline/.test(d) && d !== "contents";
    if (block) out.push("\n");
    if (tag === "LI") out.push("- ");
    for (const c of node.childNodes) walk(c);
    if (node.shadowRoot) for (const c of node.shadowRoot.childNodes) walk(c);
    if (tag === "TD" || tag === "TH") out.push(" | ");
    if (block) out.push("\n");
  };
  if (document.body) walk(document.body);
  let text = out.join("").replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  const all = text.length;
  if (all > max) text = text.slice(0, max) + "\n… (" + (all - max) + " more characters: scroll isn't needed, this is the whole page's text cut short)";
  return text;
})`;
export function text(chatId: string): Promise<string> {
  return use(chatId, false, async (b) => {
    await settle(b, 2000);
    const said = String((await evaluate(b, `${READ}(6000)`)) || "");
    return `${await titleOf(b).then((t) => (t ? `“${t}” ` : ""))}(${b.url}):\n\n${said || "(Nothing is written on this page.)"}`;
  });
}

/** The console's errors and the failed requests since the page opened. */
export function consoleOf(chatId: string): Promise<string> {
  return use(chatId, false, async (b) => {
    await settle(b, 1500);
    const all = [
      b.errors.length ? `Console errors (${b.errors.length}):\n${b.errors.map((e) => `- ${e}`).join("\n")}` : "",
      b.failed.length ? `Requests that failed (${b.failed.length}):\n${b.failed.map((e) => `- ${e}`).join("\n")}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    return all || `No errors in the console and no failed requests since ${b.url} opened.`;
  });
}

/** The window's size, for a look at the page as a phone or a small screen shows it. */
export function viewport(chatId: string, width: unknown, height: unknown): Promise<string> {
  const w = Math.round(Math.min(2560, Math.max(280, Number(width) || WIDTH))),
    h = Math.round(Math.min(2000, Math.max(300, Number(height) || HEIGHT)));
  return use(chatId, true, async (b) => {
    await send(b, "Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    b.width = w;
    b.height = h;
    await settle(b, 2500);
    const wide = await evaluate(b, "document.documentElement.scrollWidth - innerWidth", 3000).catch(() => 0);
    return `The window is now ${w}×${h} px${w <= 600 ? " (as on a phone)" : ""}.${Number(wide) > 1 ? ` At this width the page is ${wide} px wider than the window (it scrolls sideways).` : ""} Take a picture with browser_screenshot to see it.`;
  });
}

/** The styles and the box of what a selector names (a pseudo-element too: "dialog::backdrop"), or what lies at a spot
 *  of the window and the colour shown there. So a model can check a colour, a blur or what covers what by asking,
 *  rather than by reading the pixels of a picture itself. (Plain script in a string, as FIND.) */
const INSPECT = String.raw`(function (sel, x, y, extra) {
  const PROPS = ["display", "position", "z-index", "width", "height", "color", "background-color", "background-image", "opacity", "filter", "backdrop-filter", "overflow", "visibility", "font-size", "border-radius", "transform", "pointer-events"];
  const say = (el) => "<" + el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + (typeof el.className === "string" && el.className.trim() ? "." + el.className.trim().split(/\s+/).slice(0, 4).join(".") : "") + ">";
  const styles = (el, pseudo) => {
    const s = getComputedStyle(el, pseudo || null), out = {};
    for (const p of PROPS.concat(extra)) {
      const v = s.getPropertyValue(p).trim();
      // (Only what says something: the usual values of a plain box are left out, unless asked for by name.)
      if (!extra.includes(p) && (v === "" || v === "none" || v === "auto" || v === "normal" || v === "visible" || v === "static" || v === "0px" || (p === "opacity" && v === "1") || (p === "background-color" && v === "rgba(0, 0, 0, 0)"))) continue;
      out[p] = v.length > 160 ? v.slice(0, 159) + "…" : v;
    }
    return out;
  };
  const box = (el) => { const r = el.getBoundingClientRect(); return Math.round(r.left) + "," + Math.round(r.top) + " " + Math.round(r.width) + "×" + Math.round(r.height); };
  if (sel) {
    const m = String(sel).match(/^(.*?)(::?(?:before|after|backdrop|placeholder|marker|selection|first-line|first-letter))$/);
    const base = m ? m[1] : sel, pseudo = m ? m[2] : "";
    let els;
    try { els = [...document.querySelectorAll(base)]; } catch (e) { return { error: "That isn't a selector the page understands: " + sel }; }
    if (!els.length) return { error: "Nothing on the page matches " + sel + "." };
    return { count: els.length, found: els.slice(0, 3).map((el) => ({ what: say(el) + pseudo, box: pseudo ? "" : box(el), styles: styles(el, pseudo) })) };
  }
  const stack = document.elementsFromPoint(x, y).slice(0, 6).map((el) => ({ what: say(el), box: box(el), styles: styles(el, "") }));
  return { stack, sx: scrollX, sy: scrollY };
})`;

/** The one pixel of a 1×1 PNG (Chrome's own: 8 bits, RGB or RGBA). With a single pixel every filter leaves the bytes
 *  as they are, so no filter needs undoing. */
function pixelOf(png: Buffer): string {
  let at = 8,
    kind = 2;
  const idat: Buffer[] = [];
  while (at < png.length) {
    const len = png.readUInt32BE(at),
      type = png.toString("ascii", at + 4, at + 8);
    if (type === "IHDR") kind = png[at + 8 + 9];
    if (type === "IDAT") idat.push(png.subarray(at + 8, at + 8 + len));
    at += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const [r, g, b] = [raw[1], raw[2], raw[3]],
    a = kind === 6 ? raw[4] : 255;
  const hex = "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
  return `rgb(${r}, ${g}, ${b})${a < 255 ? ` alpha ${a}` : ""} (${hex})`;
}

/** What a selector names, or what lies at a spot of the window and what colour shows there. */
export function inspect(
  chatId: string,
  o: { selector?: unknown; x?: unknown; y?: unknown; props?: unknown },
): Promise<string> {
  const selector = String(o.selector || "").trim(),
    x = Number(o.x),
    y = Number(o.y);
  const props = (Array.isArray(o.props) ? o.props : [])
    .map((p) => String(p).trim())
    .filter((p) => /^(--)?[a-z][a-z0-9-]*$/i.test(p))
    .slice(0, 20);
  const spot = Number.isFinite(x) && Number.isFinite(y);
  if (!selector && !spot)
    throw new BrowserSays(
      'Say what to look at: {"selector": ".card"} (its styles and box) or {"x": 640, "y": 400} (what lies there and the colour shown).',
    );
  return use(chatId, false, async (b) => {
    await settle(b, 1500);
    const lines = (styles: Record<string, string>) =>
      Object.entries(styles)
        .map(([k, v]) => `    ${k}: ${v}`)
        .join("\n");
    if (selector) {
      const got = await evaluate(b, `${INSPECT}(${JSON.stringify(selector)}, 0, 0, ${JSON.stringify(props)})`);
      if (got?.error) return got.error;
      return [
        `${got.count} element${got.count === 1 ? " matches" : "s match"} ${selector}${got.count > 3 ? " (the first 3 shown)" : ""}:`,
        ...got.found.map(
          (f: any) =>
            `  ${f.what}${f.box ? ` at ${f.box} (x,y w×h, in the window)` : ""}\n${lines(f.styles) || "    (nothing but the usual values)"}`,
        ),
      ].join("\n");
    }
    const px = Math.round(Math.min(Math.max(x, 0), b.width - 1)),
      py = Math.round(Math.min(Math.max(y, 0), b.height - 1));
    const got = await evaluate(b, `${INSPECT}("", ${px}, ${py}, ${JSON.stringify(props)})`);
    let colour = "";
    try {
      const shot = await send(
        b,
        "Page.captureScreenshot",
        { format: "png", clip: { x: px + (got?.sx || 0), y: py + (got?.sy || 0), width: 1, height: 1, scale: 1 } },
        10_000,
      );
      colour = pixelOf(Buffer.from(shot.data, "base64"));
    } catch {
      colour = "(the colour couldn't be read)";
    }
    return [
      `At ${px},${py} the window shows ${colour}.`,
      "What lies there, topmost first:",
      ...(got?.stack || []).map(
        (f: any) => `  ${f.what} at ${f.box}\n${lines(f.styles) || "    (nothing but the usual values)"}`,
      ),
    ].join("\n");
  });
}

/** What can be told about how the page looks without looking at it: its outline, its pictures, the colours of its
 *  main parts, and what's measurably wrong (parts wider than the window, text that's cut off or lies on other text,
 *  text too faint to read). For a model that can't see pictures, and as checks that aren't opinions. */
const LOOK = String.raw`(function () {
  const lines = [], vw = innerWidth, vh = innerHeight;
  const vis = (el) => { const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; const s = getComputedStyle(el); return s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) > 0.05; };
  const one = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
  const name = (el) => el.tagName.toLowerCase() + (el.id ? "#" + el.id : el.classList && el.classList.length ? "." + [...el.classList].slice(0, 2).join(".") : "");
  const rgb = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c || ""); if (!m) return null; const p = m[1].split(/[,\s/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const hex = (c) => "#" + [c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
  const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
  // The colour behind an element: its own background, or the first one behind it that isn't see-through (null: a picture).
  const behind = (el) => { let c = { r: 0, g: 0, b: 0, a: 0 }; const stack = []; for (let e = el; e; e = e.parentElement) { const s = getComputedStyle(e); if (s.backgroundImage && s.backgroundImage !== "none") return null; const bg = rgb(s.backgroundColor); if (bg && bg.a > 0) { stack.push(bg); if (bg.a >= 1) break; } } let base = { r: 255, g: 255, b: 255, a: 1 }; for (let i = stack.length - 1; i >= 0; i--) base = over(stack[i], base); return base; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

  const docH = Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0), docW = document.documentElement.scrollWidth;
  const bs = document.body ? getComputedStyle(document.body) : null, pageBg = document.body ? behind(document.body) : null;
  lines.push("Window " + vw + "×" + vh + " px; the page is " + docH + " px high" + (docH > vh + 2 ? " (" + (docH / vh).toFixed(1) + " windows)" : "") + "." + (bs ? " Background " + (pageBg ? hex(pageBg) : "a picture") + ", text " + (rgb(bs.color) ? hex(rgb(bs.color)) : bs.color) + ", " + one(bs.fontFamily.split(",")[0].replace(/["']/g, ""), 30) + " " + Math.round(parseFloat(bs.fontSize)) + " px." : ""));

  const heads = [...document.querySelectorAll("h1,h2,h3")].filter(vis).slice(0, 10).map((h) => h.tagName.toLowerCase() + " “" + one(h.innerText, 50) + "”");
  const count = (sel) => [...document.querySelectorAll(sel)].filter(vis).length;
  lines.push("On it: " + (heads.length ? "headings " + heads.join(", ") + "; " : "no headings; ") + count("a[href]") + " links, " + count("button,[role=button],input[type=submit],input[type=button]") + " buttons, " + count("input:not([type=hidden]):not([type=submit]):not([type=button]),textarea,select") + " fields.");

  const imgs = [...document.querySelectorAll("img")], broken = imgs.filter((i) => i.complete && !i.naturalWidth);
  if (imgs.length) lines.push("Pictures: " + imgs.length + (imgs.filter(vis).length ? " (" + imgs.filter(vis).slice(0, 5).map((i) => { const r = i.getBoundingClientRect(); return Math.round(r.width) + "×" + Math.round(r.height); }).join(", ") + (imgs.length > 5 ? ", …" : "") + " px)" : "") + (broken.length ? "; " + broken.length + " didn't load: " + broken.slice(0, 3).map((i) => one(i.getAttribute("src"), 50)).join(", ") : "") + ".");

  // The main parts: the page's landmarks, or what stands directly in it.
  let parts = [...document.querySelectorAll("header,nav,main,aside,footer,[role=banner],[role=navigation],[role=main]")].filter(vis);
  if (parts.length < 2 && document.body) { let top = document.body; while (top.children.length === 1 && vis(top.children[0])) top = top.children[0]; parts = [...top.children].filter(vis); }
  const blocks = parts.slice(0, 8).map((el) => { const r = el.getBoundingClientRect(), s = getComputedStyle(el), bg = behind(el), fg = rgb(s.color); return name(el) + " " + Math.round(r.width) + "×" + Math.round(r.height) + " at " + Math.round(r.left + scrollX) + "," + Math.round(r.top + scrollY) + " (" + (bg ? hex(bg) : "picture") + (fg ? ", text " + hex(fg) : "") + ")"; });
  if (blocks.length) lines.push("Main parts: " + blocks.join("; ") + (parts.length > 8 ? "; …" : "") + ".");

  const wrong = [];
  if (docW > vw + 1) {
    const wide = [...document.querySelectorAll("body *")].filter((el) => { if (!vis(el)) return false; const r = el.getBoundingClientRect(); return r.right > vw + 1 && r.width > 4 && getComputedStyle(el).position !== "fixed"; });
    const outer = wide.filter((el) => !wide.some((o) => o !== el && o.contains(el) === false && el.contains(o))).slice(0, 4);
    wrong.push("The page is " + (docW - vw) + " px wider than the window (it scrolls sideways)" + (outer.length ? ": " + outer.map((el) => name(el) + " reaches " + Math.round(el.getBoundingClientRect().right) + " px").join(", ") : "") + ".");
  }
  // Text: the elements that have words of their own.
  const texts = [];
  const tw = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
  const seen = new Set();
  for (let n = tw.nextNode(); n && texts.length < 400; n = tw.nextNode()) { const el = n.parentElement; if (!el || seen.has(el) || !n.nodeValue.trim() || /^(SCRIPT|STYLE|NOSCRIPT|OPTION)$/.test(el.tagName)) continue; seen.add(el); if (vis(el)) texts.push(el); }
  const cut = [], faint = [], small = [];
  for (const el of texts) {
    const s = getComputedStyle(el), size = parseFloat(s.fontSize), words = one(el.innerText || el.textContent, 30);
    if ((s.overflow !== "visible" || s.textOverflow === "ellipsis") && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) && el.clientWidth > 0 && !/^(auto|scroll)$/.test(s.overflowY) && !/^(auto|scroll)$/.test(s.overflowX) && !/^(TEXTAREA|INPUT|SELECT)$/.test(el.tagName)) cut.push(name(el) + " “" + words + "”");
    if (size && size < 11) small.push(size);
    const fg = rgb(s.color), bg = behind(el);
    if (fg && bg && fg.a > 0.1 && !el.disabled && !el.closest("[disabled],[aria-disabled=true]")) {
      const c = ratio(over(fg, bg), bg), big = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700);
      if (c < (big ? 3 : 4.5)) faint.push({ c, say: name(el) + " “" + words + "” " + hex(over(fg, bg)) + " on " + hex(bg) + " (" + c.toFixed(1) + ":1, needs " + (big ? "3" : "4.5") + ":1)" });
    }
  }
  const lap = [];
  const rects = texts.slice(0, 250).map((el) => ({ el, r: el.getBoundingClientRect() }));
  for (let i = 0; i < rects.length && lap.length < 4; i++) for (let j = i + 1; j < rects.length && lap.length < 4; j++) {
    const a = rects[i], b = rects[j];
    if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
    const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
    if (w > 2 && h > 2 && w * h > 0.3 * Math.min(a.r.width * a.r.height, b.r.width * b.r.height)) lap.push(name(a.el) + " “" + one(a.el.innerText, 20) + "” and " + name(b.el) + " “" + one(b.el.innerText, 20) + "”");
  }
  if (cut.length) wrong.push("Text that's cut off (" + cut.length + "): " + cut.slice(0, 4).join("; ") + ".");
  if (lap.length) wrong.push("Text lying on other text: " + lap.join("; ") + ".");
  if (faint.length) { faint.sort((a, b) => a.c - b.c); wrong.push("Text too faint against what's behind it (" + faint.length + "): " + faint.slice(0, 5).map((f) => f.say).join("; ") + "."); }
  if (small.length) wrong.push(small.length + " pieces of text are smaller than 11 px (the smallest " + Math.min.apply(null, small) + " px).");
  if (broken.length && !imgs.length) wrong.push(broken.length + " pictures didn't load.");
  if (!texts.length && !imgs.length) wrong.push("The page is empty: nothing is written or shown on it.");
  lines.push(wrong.length ? "Measurably wrong:\n" + wrong.map((w) => "- " + w).join("\n") : "Measured and fine: nothing is wider than the window, no text is cut off or lies on other text, and all text is strong enough against what's behind it.");
  return lines.join("\n");
})()`;
const lookAt = (b: Browser): Promise<string> =>
  evaluate(b, LOOK, 8000).then((t) => {
    const s = String(t || "");
    return s.length > 2600 ? `${s.slice(0, 2600)}…` : s;
  });
/** That description, of the page as it is now. */
export function look(chatId: string): Promise<string> {
  return use(chatId, false, async (b) => {
    await settle(b, 2000);
    return lookAt(b);
  });
}

/** Opens the URL in that chat's headless browser, waits for it to load, collects the console's errors and failed
 *  requests, takes a picture. `ok`: it loaded and the server didn't answer with an error (the console's errors and
 *  the failed requests are in `errors`, whatever `ok` says). `look`: what can be measured of how it looks (above). */
export async function pageCheck(
  chatId: string,
  url: string,
): Promise<{ ok: boolean; title: string; status: number; errors: string[]; png?: Buffer; look?: string }> {
  try {
    const address = addressOf(chatId, url);
    return await use(chatId, true, async (b) => {
      // (Always at the usual size, whatever the builder last set.)
      if (b.width !== WIDTH || b.height !== HEIGHT) {
        await send(b, "Emulation.setDeviceMetricsOverride", {
          width: WIDTH,
          height: HEIGHT,
          deviceScaleFactor: 1,
          mobile: false,
        });
        b.width = WIDTH;
        b.height = HEIGHT;
      }
      const r = await openIn(b, address);
      if (!r.loaded) return { ok: false, title: "", status: r.status, errors: [`The page didn't open: ${r.why}.`] };
      const errors = [...r.errors, ...r.failed.map((f) => `Request failed: ${f}`), ...(r.why ? [`It ${r.why}.`] : [])];
      const shot = await shoot(b, false).catch(() => null),
        seen = await lookAt(b).catch(() => "");
      return {
        ok: r.status < 400,
        title: r.title,
        status: r.status,
        errors,
        ...(shot ? { png: shot.png } : {}),
        ...(seen ? { look: seen } : {}),
      };
    });
  } catch (e) {
    return { ok: false, title: "", status: 0, errors: [(e as Error).message] };
  }
}
