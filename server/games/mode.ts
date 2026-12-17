// Game mode's doing: what leaves the graphics card while a game runs (a model answering is let finish, or its chats
// stopped), and Strata's model put back once the game is over. Its state is kept here, in `s`.
import fs from "node:fs";
import path from "node:path";
import { cardHeld, gameMode } from "../gamestate";
import { inUse, loadedLocal, unload } from "../local";
import { runStates, stopRun } from "../runs";
import { DATA, readSettings } from "../store";
import { ensureStrata, strataReady } from "../strata";
import type { Game } from "./look";

/** How long after a game is gone the model comes back: a crash or a quick restart doesn't load it for nothing. */
export const AFTER_MS = 30_000;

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
export const readBack = (): string => {
  try {
    const v = JSON.parse(fs.readFileSync(FILE, "utf8")).back;
    return typeof v === "string" ? v : "";
  } catch {
    return "";
  }
};
export function keepBack(back: string) {
  try {
    if (back) fs.writeFileSync(FILE, JSON.stringify({ back }));
    else fs.rmSync(FILE, { force: true });
  } catch {
    /* then it isn't put back */
  }
}

/** What game mode saw and is doing: the game, whether it was switched on by hand, since when, when the game went, what a
 *  model is waited for. */
export const s = {
  game: null as Game | null,
  byHand: false,
  since: 0,
  goneAt: 0,
  wait: "",
  freeing: false,
  looked: false,
};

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
export async function putBack() {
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
export async function over() {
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
