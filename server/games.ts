// Game mode (Settings → Local models → Game mode): while a game runs, the models on this computer leave the graphics
// card, and Strata's comes back once the game is over.
//
// What is a game: what Steam says is running, a program Windows itself noted as a game (its GameConfigStore, which the
// Game Bar keeps), and the programs the person added. Never one they said isn't a game. Only which programs run is
// looked at, never a game itself. One hidden PowerShell looks every few seconds and says a line when asked to: starting
// one for each look would cost a quarter of a second of work every time (and `tasklist` took 9 s on 2026-12-14).
//
// A model that is answering is let finish first, or stopped when Settings says so. While the card is held nothing loads a
// model by itself (gamestate.ts: strata.ts, local.ts ask); "Load anyway" lets it, until that game is over.
//
//   GET  /api/games          → what game mode is doing
//   GET  /api/games/running  → the programs with a window, to add one from
//   POST /api/games/now      { on } → by hand, whatever runs
//   POST /api/games/anyway   → load the model though the game runs
import { execFile, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { cardHeld, gameMode } from "./gamestate";
import { inUse, loadedLocal, unload } from "./local";
import { runStates, stopRun } from "./runs";
import { DATA, readSettings } from "./store";
import { ensureStrata, strataReady } from "./strata";

/** `key`: what "Not a game" is kept by (a program's path, or "steam:<id>"). */
export interface Game {
  key: string;
  name: string;
}
const WIN = process.platform === "win32";
const EVERY_S = 4;
/** How long after a game is gone the model comes back: a crash or a quick restart doesn't load it for nothing. */
export const AFTER_MS = 30_000;

// ---- Looking -----------------------------------------------------------------------------------------------------------

// (One line a look: the key, a tab, the name; "-" for none. It ends by itself when Archmarshal is gone.)
const LOOK = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$mine = @($env:GAME_EXTRA -split '\\|' | Where-Object { $_ })
$not = @($env:GAME_NOT -split '\\|' | Where-Object { $_ })
$known = @{}; $turn = 0
while ($true) {
  if (-not (Get-Process -Id $env:GAME_PARENT)) { exit }
  if ($turn % 15 -eq 0) {
    $known = @{}
    foreach ($m in $mine) { $known[[IO.Path]::GetFileNameWithoutExtension($m)] += @($m) }
    foreach ($k in Get-ChildItem 'HKCU:\\System\\GameConfigStore\\Children') { $f = (Get-ItemProperty $k.PSPath).MatchedExeFullPath; if ($f) { $known[[IO.Path]::GetFileNameWithoutExtension($f)] += @($f) } }
  }
  $turn++
  $hit = '-'
  foreach ($p in [Diagnostics.Process]::GetProcesses()) {
    $want = $known[$p.ProcessName]
    if (-not $want) { continue }
    $at = $p.Path
    $ok = $false
    foreach ($w in $want) { if ($w -notmatch '[\\\\/]' -or $w -eq $at -or -not $at) { $ok = $true } }
    $key = $(if ($at) { $at } else { $p.ProcessName + '.exe' })
    if (-not $ok -or $not -contains $key) { continue }
    $title = $(if ($at) { [Diagnostics.FileVersionInfo]::GetVersionInfo($at).FileDescription })
    $hit = $key + [char]9 + $(if ($title) { $title } else { $p.ProcessName }); break
  }
  if ($hit -eq '-') {
    $id = (Get-ItemProperty 'HKCU:\\Software\\Valve\\Steam').RunningAppID
    if ($id -and $not -notcontains "steam:$id") { $n = (Get-ItemProperty "HKCU:\\Software\\Valve\\Steam\\Apps\\$id").Name; $hit = "steam:$id" + [char]9 + $(if ($n) { $n } else { 'Steam' }) }
  }
  [Console]::Out.WriteLine($hit)
  Start-Sleep -Seconds ${EVERY_S}
}`;
export function lineOf(line: string): Game | null {
  const [key, name] = line.trim().split("\t");
  return key && key !== "-" ? { key: key.slice(0, 500), name: (name || path.basename(key)).trim().slice(0, 80) } : null;
}
/** Starts looking; `tell` gets each look. Returns what ends it. Tests put their own in. */
export const eyes = {
  watch(extra: string[], not: string[], tell: (g: Game | null) => void, gone: () => void): () => void {
    const child: ChildProcess = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", LOOK], {
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
      env: { ...process.env, GAME_EXTRA: extra.join("|"), GAME_NOT: not.join("|"), GAME_PARENT: String(process.pid) },
    });
    let rest = "",
      ended = false;
    child.stdout!.setEncoding("utf8").on("data", (d: string) => {
      const lines = (rest + d).split(/\r?\n/);
      rest = lines.pop() || "";
      const last = lines.filter((l) => l.trim()).at(-1);
      if (last && !ended) tell(lineOf(last));
    });
    const over = () => {
      if (!ended) {
        ended = true;
        gone();
      }
    };
    child.on("error", over);
    child.on("close", over);
    return () => {
      ended = true;
      child.kill();
    };
  },
};

// ---- What it does about it ---------------------------------------------------------------------------------------------

/** What leaves the card and comes back; tests put their own in. */
export const card = {
  loaded: loadedLocal,
  inUse,
  unload,
  stopChats: (provider: string) => {
    for (const r of runStates())
      if ((r.state === "working" || r.state === "waiting") && r.model?.startsWith(`${provider}::`)) stopRun(r.chatId);
  },
  /** ("last": the one Strata ran last, when Archmarshal was started while the game ran.) */
  load: (model: string) => (model === "last" ? ensureStrata() : strataReady(model)),
};
const FILE = path.join(DATA, "game-mode.json");
/** Strata's model that was taken off the card, to be put back: kept on disk, as Archmarshal may be started again meanwhile. */
const readBack = (): string => {
  try {
    const v = JSON.parse(fs.readFileSync(FILE, "utf8")).back;
    return typeof v === "string" ? v : "";
  } catch {
    return "";
  }
};
function keepBack(back: string) {
  try {
    if (back) fs.writeFileSync(FILE, JSON.stringify({ back }));
    else fs.rmSync(FILE, { force: true });
  } catch {
    /* then it isn't put back */
  }
}

const s = { game: null as Game | null, byHand: false, since: 0, goneAt: 0, wait: "", freeing: false, looked: false };

async function free() {
  if (s.freeing) return;
  s.freeing = true;
  try {
    s.wait = "";
    for (const l of await card.loaded()) {
      if (!cardHeld()) return;
      const why = await card.inUse(l);
      if (why) {
        if (readSettings().games.stop) card.stopChats(l.providerId);
        s.wait = `${l.model} ${why}`;
        continue;
      }
      try {
        await card.unload(l);
        console.log(`Game mode: ${l.model} left the graphics card (${gameMode.name || "by hand"}).`);
        if (l.providerId === "strata") keepBack(l.model);
      } catch (e) {
        s.wait = (e as Error).message;
      }
    }
  } finally {
    s.freeing = false;
  }
}
/** Puts Strata's model back, unless something else was loaded meanwhile. */
async function putBack() {
  const back = readBack();
  if (!back) return;
  keepBack("");
  if ((await card.loaded()).length) return;
  await Promise.resolve(card.load(back)).catch((e) =>
    console.error(`Game mode: ${back} couldn't be loaded again: ${(e as Error).message}`),
  );
}

/** One look's outcome (also by hand, and for the tests: `now`). */
export async function seen(found: Game | null, now = Date.now()): Promise<void> {
  s.looked = true;
  s.game = found;
  if (found || s.byHand) {
    s.goneAt = 0;
    if (!gameMode.on) {
      Object.assign(gameMode, { on: true, anyway: false });
      s.since = now;
    }
    gameMode.name = found?.name || "";
    if (cardHeld()) await free();
  } else if (gameMode.on) {
    s.goneAt ||= now;
    if (now - s.goneAt >= AFTER_MS) await over();
  } else if (readBack()) await putBack();
}
async function over() {
  Object.assign(gameMode, { on: false, name: "", anyway: false });
  Object.assign(s, { goneAt: 0, since: 0, wait: "" });
  await putBack();
}
/** On or off by hand. Off while a game runs: the model is loaded all the same, until the next game. */
export async function byHand(on: boolean) {
  s.byHand = on;
  if (on) {
    gameMode.anyway = false;
    return seen(s.game);
  }
  if (!gameMode.on) return;
  if (s.game) return anyway();
  await over();
}
export async function anyway() {
  if (!cardHeld()) return;
  gameMode.anyway = true;
  s.wait = "";
  await putBack();
}
/** Strata's last model was to start with Archmarshal, but the card is held: it's loaded after the game. */
export function afterGame() {
  if (!readBack()) keepBack("last");
}

// ---- Running it --------------------------------------------------------------------------------------------------------

let stop: (() => void) | null = null,
  started: string | null = null,
  retryAt = 0;
/** Looks, or stops looking, as Settings says now. */
export function keepLooking() {
  const g = readSettings().games,
    want = WIN && g.on ? JSON.stringify([g.extra, g.not]) : "";
  if (want === started && (stop || !want || Date.now() < retryAt)) return;
  stop?.();
  stop = null;
  started = want;
  if (!want) {
    // (Not looking, or not any more: what it did by itself is over. What was left to put back from before is put back.)
    Object.assign(s, { looked: true, game: null });
    if (!s.byHand) void (gameMode.on ? over() : putBack()).catch(() => {});
    return;
  }
  // (It ended by itself: tried again in half a minute.)
  stop = eyes.watch(
    g.extra,
    g.not,
    (found) => void seen(found).catch(() => {}),
    () => {
      stop = null;
      retryAt = Date.now() + 30_000;
      s.looked = true;
    },
  );
}
export function startGames() {
  keepLooking();
  setInterval(keepLooking, 5000).unref();
  process.on("exit", () => stop?.());
}
/** The first look is done (or takes too long): models may start by themselves, if the card isn't held. */
export async function firstLook() {
  for (let i = 0; i < 40 && !s.looked; i++) await new Promise((r) => setTimeout(r, 200));
}

/** The programs with a window now, to pick one to add. */
function running(): Promise<{ name: string; path: string }[]> {
  if (!WIN) return Promise.resolve([]);
  const script =
    '[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false; Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.Path } | Sort-Object Path -Unique | ForEach-Object { $d = $_.MainModule.FileVersionInfo.FileDescription; "$($_.Path)`t$(if ($d) { $d } else { $_.ProcessName })" }';
  return new Promise((done) =>
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      { windowsHide: true, timeout: 15_000, maxBuffer: 4e6 },
      (_e, out) =>
        done(
          String(out || "")
            .split(/\r?\n/)
            .map(lineOf)
            .filter((g): g is Game => !!g)
            .map((g) => ({ name: g.name, path: g.key }))
            .sort((a, b) => a.name.localeCompare(b.name)),
        ),
    ),
  );
}

/** /api/games and below. False: not one of them. */
export async function handleGames(
  method: string,
  p: string,
  body: () => Promise<any>,
  json: (status: number, b: unknown) => void,
): Promise<boolean> {
  if (p !== "/api/games" && !p.startsWith("/api/games/")) return false;
  const state = () => ({
    supported: WIN,
    on: gameMode.on,
    held: cardHeld(),
    name: gameMode.name,
    key: s.game?.key || "",
    byHand: s.byHand,
    since: s.since,
    ending: !!s.goneAt,
    waiting: cardHeld() ? s.wait : "",
    back: readBack(),
  });
  if (method === "GET" && p === "/api/games") json(200, state());
  else if (method === "GET" && p === "/api/games/running") json(200, await running());
  else if (method === "POST" && p === "/api/games/now") {
    const on = (await body())?.on === true;
    void byHand(on).catch(() => {});
    json(200, state());
  } else if (method === "POST" && p === "/api/games/anyway") {
    void anyway().catch(() => {});
    json(200, state());
  } else json(404, { error: "Not found" });
  return true;
}
