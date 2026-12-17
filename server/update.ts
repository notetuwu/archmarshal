// Updates of the installed app: is there a newer release on GitHub (asked hourly when the automatic check is on, and on
// Check now at most once a minute), and installing it: the Windows installer is run silently; the portable copy, Linux
// and macOS get the new files swapped in by a small script that waits for this one to exit, then starts the new
// version without a window (the open window reloads itself once it answers). Only the packaged app does any of this.
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  type UpdateInfo,
  type UpdateMode,
  type UpdateState,
  type UpdateStatus,
  compareVersions,
} from "../shared/update";
import { HOME, PACKAGED, VERSION, stopServer } from "./desktop";
import { DATA } from "./store";

export const REPO = "notetuwu/archmarshal";
const UA = `Archmarshal/${VERSION}`;
const SETTINGS = path.join(DATA, "update.json");
/** Written by the swap script when an update couldn't be put in place (the version before was started again). */
const FAILED = path.join(DATA, "logs", "update-failed.txt");
const NAME = process.platform === "win32" ? "Archmarshal.exe" : "archmarshal";

/** update.json: whether to check by itself, and the version that ran last (to know when it was updated). */
interface Kept {
  auto?: boolean;
  seenVersion?: string;
}
const kept = (): Kept => {
  try {
    return JSON.parse(fs.readFileSync(SETTINGS, "utf8")) || {};
  } catch {
    return {};
  }
};
const keep = (change: Kept) => {
  try {
    fs.writeFileSync(SETTINGS, JSON.stringify({ ...kept(), ...change }));
  } catch {
    /* said again next time */
  }
};
const auto = (): boolean => kept().auto !== false;
// (The first start of a newer version: what's new is shown once, in Settings → Updates. A first start ever shows nothing.)
let updatedFrom: string | undefined;
if (PACKAGED) {
  const seen = kept().seenVersion;
  if (seen && compareVersions(VERSION, seen) > 0) updatedFrom = seen;
  if (seen !== VERSION) keep({ seenVersion: VERSION });
}
const writable = (dir: string) => {
  try {
    fs.accessSync(dir, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
};
/** The .app the running macOS app is in, or null. */
const macBundle = () => HOME.match(/^(.*\.app)\/Contents\/MacOS\/?$/)?.[1] || null;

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

const suffix = (mode: UpdateMode) => {
  const arch = process.arch === "arm64" ? "arm64" : "x64";
  return {
    installer: "-windows-x64-setup.exe",
    portable: "-windows-x64-portable.zip",
    mac: `-macos-${arch}.zip`,
    linux: `-linux-${arch}.tar.gz`,
    manual: "",
  }[mode];
};

const EVERY = 3600e3,
  MANUAL_GAP = 60e3;
let info: UpdateInfo | null = null,
  error = "",
  asked = 0,
  etag = "",
  lastBody: any = null,
  waitUntil = 0;
let inFlight: Promise<UpdateInfo | null> | null = null;
export const status: UpdateStatus = { phase: "idle", received: 0, total: 0 };
// (The last update didn't go in: this is the version before, started again. Said once, in Settings → Updates.)
try {
  const why = fs
    .readFileSync(FAILED, "utf8")
    .replace(/^\uFEFF/, "")
    .trim();
  fs.rmSync(FAILED, { force: true });
  Object.assign(status, {
    phase: "error",
    error: `it couldn't be put in place (${why.slice(0, 300)}), so this version was started again. See logs/update.log.`,
  });
} catch {
  /* none */
}

export const updateState = (): UpdateState => ({
  version: VERSION,
  packaged: PACKAGED,
  mode: updateMode(),
  info,
  error,
  auto: auto(),
  status,
  waitUntil,
  ...(updatedFrom ? { updatedFrom } : {}),
});

/** The latest release; `force` (Check now) asks unless it did a minute ago, otherwise the answer of the last hour is kept. */
export function checkForUpdate(force = false): Promise<UpdateInfo | null> {
  if (!PACKAGED) return Promise.resolve(null);
  const now = Date.now();
  if (now < waitUntil || (force ? now - asked < MANUAL_GAP : (info && now - info.checkedAt < EVERY) || !auto()))
    return Promise.resolve(info);
  return (inFlight ??= ask().finally(() => {
    inFlight = null;
  }));
}

async function ask(): Promise<UpdateInfo | null> {
  asked = Date.now();
  try {
    // ("Nothing changed" answers to the ETag aren't counted against GitHub's limit for this connection.)
    // (ARCHMARSHAL_UPDATE_URL: somewhere else to ask, for trying an update against a release made up on this computer.)
    const res = await fetch(
      process.env.ARCHMARSHAL_UPDATE_URL || `https://api.github.com/repos/${REPO}/releases/latest`,
      {
        headers: {
          "User-Agent": UA,
          Accept: "application/vnd.github+json",
          ...(etag && lastBody ? { "If-None-Match": etag } : {}),
        },
        signal: AbortSignal.timeout(10000),
      },
    );
    if (res.status === 403 || res.status === 429) {
      const reset = Number(res.headers.get("x-ratelimit-reset")) * 1000;
      waitUntil = reset > Date.now() ? reset : Date.now() + 3600e3;
      throw new Error("GitHub asked to wait (too many requests from this connection). It's asked again later.");
    }
    if (res.status === 404) throw new Error("There's no release on GitHub yet.");
    let rel = lastBody;
    if (res.status !== 304) {
      if (!res.ok) throw new Error(`GitHub answered HTTP ${res.status}.`);
      rel = await res.json();
      etag = res.headers.get("etag") || "";
      lastBody = rel;
    }
    const latest = String(rel.tag_name || "").replace(/^v/, ""),
      mode = updateMode(),
      end = suffix(mode);
    const a = end ? (rel.assets || []).find((x: any) => String(x.name).endsWith(end)) : null;
    info = {
      current: VERSION,
      latest,
      newer: !!latest && compareVersions(latest, VERSION) > 0,
      notesUrl: rel.html_url,
      mode: a ? mode : "manual",
      ...(a
        ? {
            asset: {
              name: a.name,
              url: a.browser_download_url,
              size: a.size,
              sha256: String(a.digest || "").replace(/^sha256:/, "") || undefined,
            },
          }
        : {}),
      checkedAt: Date.now(),
    };
    error = "";
    return info;
  } catch (e) {
    error = (e as Error).name === "TimeoutError" ? "GitHub didn't answer. Are you online?" : (e as Error).message;
    return info;
  }
}

async function download(asset: NonNullable<UpdateInfo["asset"]>): Promise<Buffer> {
  Object.assign(status, { phase: "downloading", received: 0, total: asset.size, error: undefined });
  const res = await fetch(asset.url, {
    redirect: "follow",
    headers: { "User-Agent": UA },
    signal: AbortSignal.timeout(20 * 60e3),
  });
  if (!res.ok || !res.body) throw new Error(`The download failed: HTTP ${res.status}.`);
  if (!status.total) status.total = Number(res.headers.get("content-length")) || 0;
  const parts: Buffer[] = [];
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    parts.push(Buffer.from(chunk));
    status.received += chunk.length;
  }
  const data = Buffer.concat(parts);
  if (asset.sha256 && crypto.createHash("sha256").update(data).digest("hex") !== asset.sha256)
    throw new Error("The download is damaged (its checksum doesn't match). Try again.");
  return data;
}

/** Starts a program on its own, so it keeps running when this one exits. */
const launch = (file: string, args: string[]) =>
  new Promise<void>((resolve, reject) => {
    // On Windows a program started straight from here, detached or not, ended with this one before it got going (seen:
    // the swap script never ran, and the update hung at "Installing"); started by cmd's \`start\` it keeps going. The
    // command line is written out whole (/s: cmd takes off only the outer quotes), so paths with spaces stay whole.
    const child =
      process.platform === "win32"
        ? spawn("cmd.exe", ["/d", "/s", "/c", `"start "" /b ${[file, ...args].map((a) => `"${a}"`).join(" ")}"`], {
            detached: true,
            stdio: "ignore",
            windowsHide: true,
            windowsVerbatimArguments: true,
            cwd: os.tmpdir(),
          })
        : spawn(file, args, { detached: true, stdio: "ignore", cwd: os.tmpdir() });
    child.once("error", reject);
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });

const run = (cmd: string, args: string[]) =>
  new Promise<void>((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: "ignore", windowsHide: true });
    child.once("error", reject);
    child.once("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} ended with ${code}`))));
  });

const q = (s: string) => `'${s.replace(/'/g, process.platform === "win32" ? "''" : `'\\''`)}'`;

async function install(i: UpdateInfo) {
  const data = await download(i.asset!);
  status.phase = "installing";
  const log = path.join(DATA, "logs", "update.log");
  fs.mkdirSync(path.dirname(log), { recursive: true });
  if (i.mode === "installer") {
    const setup = path.join(os.tmpdir(), i.asset!.name);
    fs.writeFileSync(setup, data);
    console.log(`Update: starting the installer for ${i.latest} (its log: ${log}).`);
    // (It waits for this app to exit, installs, and starts the new version without a window: see packaging/archmarshal.iss.)
    await launch(setup, [
      "/VERYSILENT",
      "/SUPPRESSMSGBOXES",
      "/NORESTART",
      "/CLOSEAPPLICATIONS",
      "/FORCECLOSEAPPLICATIONS",
      `/LOG=${log}`,
    ]);
    await stopServer();
    setTimeout(() => process.exit(0), 0);
    return;
  }
  // Unpacked next to what it replaces (the same disk, so it's moved in, not copied).
  const target = i.mode === "mac" ? macBundle()! : HOME;
  const stage = path.join(path.dirname(target), ".archmarshal-update");
  fs.rmSync(stage, { recursive: true, force: true });
  fs.mkdirSync(stage, { recursive: true });
  const archive = path.join(stage, i.asset!.name);
  fs.writeFileSync(archive, data);
  if (i.mode === "mac")
    await run("ditto", ["-x", "-k", archive, stage]); // keeps the bundle's links, rights and signature
  else if (i.mode === "linux") await run("tar", ["-xzf", archive, "-C", stage]);
  else
    await run(path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe"), ["-xf", archive, "-C", stage]); // Windows' own tar reads zips
  fs.rmSync(archive, { force: true });
  // What's swapped: the whole .app on macOS; the program and its app folder otherwise (the portable copy's data folder stays).
  const fresh =
    i.mode === "mac"
      ? path.join(stage, "Archmarshal.app")
      : path.join(stage, i.mode === "linux" ? "archmarshal" : "Archmarshal");
  const items =
    i.mode === "mac"
      ? [[fresh, target]]
      : [
          [path.join(fresh, NAME), path.join(HOME, NAME)],
          [path.join(fresh, "app"), path.join(HOME, "app")],
        ];
  for (const [from] of items)
    if (!fs.existsSync(from)) throw new Error(`The update doesn't contain ${path.basename(from)}.`);
  const start = i.mode === "mac" ? path.join(target, "Contents", "MacOS", NAME) : path.join(HOME, NAME);
  if (process.platform === "win32") {
    // (Not in the staging folder: the script ends by deleting that folder, and PowerShell keeps the running script
    // open, so a script inside it would leave the folder behind.)
    const script = path.join(os.tmpdir(), `archmarshal-swap-${process.pid}.ps1`);
    const list = (k: 0 | 1) => `@(${items.map((x) => q(x[k])).join(", ")})`;
    fs.writeFileSync(
      script,
      [
        `Start-Transcript -Append -Path ${q(log)} | Out-Null`,
        // (Not in a folder that's about to be moved: a folder something works in can't be.)
        `Set-Location -LiteralPath ${q(path.dirname(target))}`,
        // What this one started and left running (its whole tree, taken now, while it still runs): on Windows a child
        // doesn't end with its parent, and one whose working folder or an open file is in the app folder keeps the folder
        // from being moved. The window is left alone: it reloads itself into the new version.
        `$app = ${q(path.join(HOME, "app"))}`,
        "$all = @(Get-CimInstance Win32_Process)",
        `$kids = @(); $next = @(${process.pid}); while ($next.Count) { $found = @($all | Where-Object { $next -contains $_.ParentProcessId -and $_.ProcessId -ne $PID }); $kids += $found; $next = @($found | ForEach-Object { $_.ProcessId }) }`,
        // (One that hasn't closed after a minute is stuck closing (seen: a terminal's console that wouldn't close), and is
        // ended: waiting for it for ever left the update undone and that version running.)
        `$waited = 0; while (Get-Process -Id ${process.pid} -ErrorAction SilentlyContinue) { if ($waited -ge 300) { "The version before didn't close by itself: ending it"; Stop-Process -Id ${process.pid} -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 1; break }; $waited++; Start-Sleep -Milliseconds 200 }`,
        // First what runs from the app folder (a code chat's Claude Code, a language server); then, if a move still
        // fails, the rest of what the old version left running. Each is named in this log.
        'function Stop-One($p, $why) { if (Get-Process -Id $p.ProcessId -ErrorAction SilentlyContinue) { "Ending $($p.Name) ($($p.ProcessId)): $why"; Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue } }',
        "function Stop-FromApp { Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and (($_.ExecutablePath -and $_.ExecutablePath.StartsWith($app + '\\', 'OrdinalIgnoreCase')) -or ($_.CommandLine -and $_.CommandLine.IndexOf($app + '\\', [StringComparison]::OrdinalIgnoreCase) -ge 0)) } | ForEach-Object { Stop-One $_ 'it runs from the app folder' }; Start-Sleep -Milliseconds 500 }",
        "function Stop-LeftBehind { $kids | Where-Object { $_.Name -ne 'msedge.exe' } | ForEach-Object { Stop-One $_ 'the version before started it and left it running' }; Start-Sleep -Milliseconds 500 }",
        "Stop-FromApp",
        // (A virus scanner often holds fresh files for a moment: each move is tried for a while. A plain rename, all or
        // nothing: Move-Item, refused, copies instead and leaves half a copy at the destination, which then makes every
        // try after it fail as well — what had every update fail after one moment's hold.)
        'function Move-Retrying($from, $to) { for ($i = 0; $i -lt 120; $i++) { try { if (Test-Path -LiteralPath $from -PathType Container) { [System.IO.Directory]::Move($from, $to) } else { [System.IO.File]::Move($from, $to) }; return } catch { if ($i -eq 9) { Stop-FromApp; Stop-LeftBehind } elseif ($i % 20 -eq 19) { Stop-FromApp }; Start-Sleep -Milliseconds 500 } }; throw "Couldn\'t move $from" }',
        `$from = ${list(0)}; $to = ${list(1)}; $done = 0`,
        "try {",
        "  for ($k = 0; $k -lt $to.Count; $k++) {",
        "    Remove-Item -LiteralPath ($to[$k] + '.old') -Recurse -Force -ErrorAction SilentlyContinue",
        "    Move-Retrying $to[$k] ($to[$k] + '.old'); $done = $k + 1",
        "    Move-Retrying $from[$k] $to[$k]",
        "  }",
        "} catch {",
        // What was moved goes back, so the version before is whole and starts again; the page is told why.
        '  "Update failed: $_"',
        `  \"$_\" | Out-File -Encoding utf8 ${q(FAILED)}`,
        "  for ($k = $done - 1; $k -ge 0; $k--) { if (Test-Path -LiteralPath ($to[$k] + '.old')) { Remove-Item -LiteralPath $to[$k] -Recurse -Force -ErrorAction SilentlyContinue; try { Move-Retrying ($to[$k] + '.old') $to[$k] } catch { \"Couldn't put back $($to[$k]): $_\" } } }",
        "}",
        `Start-Process -FilePath ${q(start)} -ArgumentList '--no-window'`,
        "Start-Sleep -Seconds 5",
        "foreach ($t in $to) { Remove-Item -LiteralPath ($t + '.old') -Recurse -Force -ErrorAction SilentlyContinue }",
        `Remove-Item -LiteralPath ${q(stage)} -Recurse -Force -ErrorAction SilentlyContinue`,
      ].join("\r\n"),
    );
    await launch("powershell.exe", [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-WindowStyle",
      "Hidden",
      "-File",
      script,
    ]);
  } else {
    const script = path.join(stage, "swap.sh");
    fs.writeFileSync(
      script,
      [
        `exec >> ${q(log)} 2>&1`,
        `cd ${q(path.dirname(target))}`,
        `while kill -0 ${process.pid} 2>/dev/null; do sleep 0.2; done`,
        // (Each one swapped, or else what was moved goes back, and the version before starts again; the page is told.)
        "ok=1",
        ...items.flatMap(([from, to]) => [
          `if [ $ok = 1 ]; then rm -rf ${q(to + ".old")}; if mv ${q(to)} ${q(to + ".old")}; then mv ${q(from)} ${q(to)} || { mv ${q(to + ".old")} ${q(to)}; ok=0; }; else ok=0; fi; fi`,
        ]),
        `if [ $ok = 0 ]; then echo "A file couldn't be moved." > ${q(FAILED)}; ${items.map(([, to]) => `[ -e ${q(to + ".old")} ] && rm -rf ${q(to)} && mv ${q(to + ".old")} ${q(to)}`).join("; ")}; fi`,
        ...(i.mode === "mac" ? [`xattr -dr com.apple.quarantine ${q(target)} 2>/dev/null`] : []),
        `${q(start)} --no-window &`,
        "sleep 5",
        ...items.map(([, to]) => `rm -rf ${q(to + ".old")}`),
        `rm -rf ${q(stage)}`,
      ].join("\n"),
      { mode: 0o755 },
    );
    await launch("/bin/sh", [script]);
  }
  console.log(`Update: ${i.latest} is swapped in once this one has closed.`);
  await stopServer();
  setTimeout(() => process.exit(0), 300);
}

/** POST /api/update/install: starts the update in the background; the page follows along through GET /api/update. */
async function startUpdate() {
  if (status.phase === "downloading" || status.phase === "installing") return;
  const i = await checkForUpdate();
  if (!i?.newer || !i.asset || i.mode === "manual")
    throw new Error("There's no update this copy can install by itself.");
  install(i).catch((e) => {
    status.phase = "error";
    status.error = (e as Error).message;
    console.error("Update failed:", (e as Error).message);
  });
}

export async function handleUpdate(
  method: string,
  p: string,
  body: () => Promise<any>,
  reply: (status: number, body: unknown) => void,
): Promise<boolean> {
  if (p === "/api/update" && method === "GET") {
    await checkForUpdate();
    reply(200, updateState());
    return true;
  }
  if (p === "/api/update/check" && method === "POST") {
    await checkForUpdate(true);
    reply(200, updateState());
    return true;
  }
  if (p === "/api/update/auto" && method === "PUT") {
    keep({ auto: !!(await body()).auto });
    reply(200, updateState());
    return true;
  }
  // What's new after an update was shown: not again.
  if (p === "/api/update/seen" && method === "POST") {
    updatedFrom = undefined;
    reply(200, updateState());
    return true;
  }
  if (p === "/api/update/install" && method === "POST") {
    try {
      await startUpdate();
      reply(200, updateState());
    } catch (e) {
      reply(400, { error: (e as Error).message });
    }
    return true;
  }
  return false;
}
