// Finding apps that run on this computer, and starting one that doesn't.
//
// Finding: every port something on this computer listens on is asked for an app manifest (shared/protocol.ts); what
// answers with one and isn't in the list yet is offered to be added.
//
// Starting: an app in the list can carry how it's started (a command, run in a folder; the app's manifest can suggest
// it, the person saves it). The portal runs that, hidden and on its own (no window, and it keeps running when the
// portal ends), when the person presses Start, and for apps marked so, when the portal itself starts.
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { type Manifest, cleanManifest } from "../../shared/protocol";
import type { AppEntry } from "../../shared/types";
import { proxyPorts } from "../proxy";
import { ports } from "../share";
import { DATA, readSettings } from "../store";
import { manifestOf } from "./registry";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const portOf = (url: string) => {
  try {
    const u = new URL(url);
    return Number(u.port) || (u.protocol === "https:" ? 443 : 80);
  } catch {
    return 0;
  }
};

// ---- Finding ---------------------------------------------------------------------------------------------------------

/** Where apps usually are, for a system whose listening ports can't be listed. */
const USUAL = [3000, 4100, 5000, 5173, 8000, 8080, 47615];

/** The ports something on this computer listens on (netstat's list, which Windows, macOS and Linux all have). */
function listening(): Promise<number[]> {
  return new Promise((resolve) =>
    execFile("netstat", ["-an"], { timeout: 8000, windowsHide: true, maxBuffer: 8 << 20 }, (err, out) => {
      if (err) return resolve(USUAL);
      const found = new Set<number>();
      for (const line of String(out).split("\n")) {
        if (!/\bLISTEN/i.test(line) || !/^\s*tcp/i.test(line)) continue;
        // The first address on the line is the local one: "127.0.0.1:5173", "[::]:5173", or on macOS "127.0.0.1.5173".
        const local = line
            .trim()
            .split(/\s+/)
            .slice(1)
            .find((t) => /[:.]\d{1,5}$/.test(t)),
          p = Number(local?.match(/(\d{1,5})$/)?.[1]);
        if (p >= 1024 && p < 65536) found.add(p);
      }
      resolve(found.size ? [...found] : USUAL);
    }),
  );
}

/** Apps running on this computer that aren't in the list: each with its address and what it says about itself. */
export async function findApps(): Promise<{ url: string; manifest: Manifest }[]> {
  const entries = readSettings().apps,
    known = new Set(entries.map((e) => portOf(e.url)));
  const have = new Set(
    (await Promise.all(entries.map((e) => manifestOf(e.url)))).flatMap((m) => (m.manifest ? [m.manifest.id] : [])),
  );
  // (Not the portal itself, nor the ports it shows the apps' pages through: those would answer as the apps.)
  const ask = (await listening())
    .filter((p) => p !== ports.api && !proxyPorts().has(p) && !known.has(p))
    .sort((a, b) => a - b);
  const found = await Promise.all(
    ask.map(async (p) => {
      const url = `http://127.0.0.1:${p}`;
      try {
        const res = await fetch(`${url}/api/portal/manifest`, { signal: AbortSignal.timeout(1500) });
        const manifest = res.ok ? cleanManifest(await res.json().catch(() => null)) : null;
        return manifest ? [{ url, manifest }] : [];
      } catch {
        return [];
      }
    }),
  );
  // One app can answer on two ports (a second one for phones): the first is kept. One that's in the list already
  // under another address isn't offered again.
  const ids = new Set<string>();
  return found.flat().filter((f) => !have.has(f.manifest.id) && !ids.has(f.manifest.id) && !!ids.add(f.manifest.id));
}

// ---- Starting --------------------------------------------------------------------------------------------------------

const logFile = (url: string) => path.join(DATA, "logs", `app-${portOf(url)}.log`);
const logTail = (url: string) => {
  try {
    return fs.readFileSync(logFile(url), "utf8").trim().split(/\r?\n/).slice(-6).join("\n").slice(-800);
  } catch {
    return "";
  }
};

/** Runs an app's start command in its folder: hidden, on its own, with what it prints kept in data/logs. */
function launch(entry: AppEntry) {
  const { cwd, command } = entry.start!,
    log = logFile(entry.url);
  if (cwd && !fs.existsSync(cwd)) throw new Error(`The folder ${cwd} doesn't exist.`);
  fs.mkdirSync(path.dirname(log), { recursive: true });
  fs.writeFileSync(log, `${new Date().toISOString()} ${command}\n`);
  // The app gets this computer's usual environment, not the portal's own settings (its PORT would move the app).
  const { PORT: _p, APP_PORT: _a, API_PORT: _i, PORTAL_DATA: _d, ...env } = process.env;
  if (process.platform === "win32") {
    // Started through PowerShell with a hidden window, so neither the command nor anything it starts shows a console,
    // and it isn't ended together with the portal (a process Node starts directly would be).
    const child = spawn(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-Command",
        "Start-Process -FilePath $env:ComSpec -ArgumentList $env:PORTAL_APP_RUN -WorkingDirectory $env:PORTAL_APP_DIR -WindowStyle Hidden",
      ],
      {
        stdio: "ignore",
        windowsHide: true,
        env: { ...env, PORTAL_APP_RUN: `/d /s /c "${command} >> "${log}" 2>&1"`, PORTAL_APP_DIR: cwd || process.cwd() },
      },
    );
    child.on("error", () => {
      /* said by the wait below: it never answers */
    });
    return;
  }
  const out = fs.openSync(log, "a");
  const child = spawn(command, {
    cwd: cwd || undefined,
    shell: true,
    detached: true,
    stdio: ["ignore", out, out],
    env,
  });
  child.on("error", () => {});
  child.unref();
  fs.closeSync(out);
}

type Started = { ok: true; version: string; /** False: it was running already. */ started: boolean };
const starting = new Map<string, Promise<Started>>();
/** Starts an app the way its entry says and waits until it answers (it may build itself first, so up to two minutes).
 *  One that answers already is left alone. */
export function startApp(entry: AppEntry): Promise<Started> {
  const going = starting.get(entry.url);
  if (going) return going;
  const work = (async () => {
    const now = await manifestOf(entry.url, true);
    if (now.manifest) return { ok: true as const, version: now.manifest.version || "", started: false };
    if (!entry.start?.command) throw new Error("How to start this app isn't set (Settings → Apps).");
    launch(entry);
    // Asked often at first (an app that's built answers within half a second), then less: one that builds itself
    // first can take minutes.
    for (const t0 = Date.now(); Date.now() - t0 < 120_000;) {
      await sleep(Date.now() - t0 < 5000 ? 100 : 500);
      const { manifest } = await manifestOf(entry.url, true);
      if (manifest) return { ok: true as const, version: manifest.version || "", started: true };
    }
    const said = logTail(entry.url);
    throw new Error(`It was started, but nothing answers at ${entry.url}.${said ? ` It said:\n${said}` : ""}`);
  })().finally(() => starting.delete(entry.url));
  starting.set(entry.url, work);
  return work;
}

/** With the portal: the apps marked to start with it, if they aren't running. */
export function startAppsMarked() {
  for (const e of readSettings().apps) {
    if (e.enabled && e.start?.auto && e.start.command)
      startApp(e).then(
        (r) => {
          if (r.started) console.log(`Started the app at ${e.url}.`);
        },
        (err) => console.log(`Couldn't start the app at ${e.url}: ${(err as Error).message.split("\n")[0]}`),
      );
  }
}
