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
//
// Parts: look.ts (which game runs), mode.ts (what leaves the card and comes back); here the looking is kept going and
// the routes answered.
import { cardHeld, gameMode } from "../gamestate";
import { readSettings } from "../store";
import { type Game, WIN, eyes, running } from "./look";
import { anyway, byHand, over, putBack, readBack, s, seen } from "./mode";

export type { Game } from "./look";
export { eyes, lineOf } from "./look";
export { AFTER_MS, afterGame, anyway, byHand, card, seen } from "./mode";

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
