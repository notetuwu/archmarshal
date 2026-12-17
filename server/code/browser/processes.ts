// The browser's program and its processes: finding Edge or Chrome, ending a browser (never by name), its folders.
import { execFile, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { BrowserSays, type Browser, browsers } from "./state";

// ---- Starting and ending ---------------------------------------------------------------------------------------------

/** Edge, or Chrome: where it is on this computer ("" when neither is). */
export function findBrowser(): string {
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
export function killTree(pid: number, sync = false) {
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
export async function holdersOf(dirs: string[]): Promise<number[]> {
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
export function clear(dir: string, tries = 5) {
  fs.rm(dir, { recursive: true, force: true, maxRetries: 2 }, (e) => {
    if (e && tries > 0) setTimeout(() => clear(dir, tries - 1), 1500).unref();
  });
}

export function end(b: Browser, sync = false) {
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
