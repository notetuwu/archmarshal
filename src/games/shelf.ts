// The games window's shelf: its three games, the best scores kept in this browser, the theme's colours for them,
// and whether a key goes to a field being typed in.
import { Blocks } from "./blocks";
import { Bricks } from "./bricks";
import type { Colors, Game } from "./game";
import { Snake } from "./snake";

export const BEST = "portal-game-best",
  LAST = "portal-game",
  SPOT = "portal-game-spot";
export type Status = "ready" | "playing" | "paused" | "over";
export const games: Game[] = [new Snake(), new Blocks(), new Bricks()];
export const bests = (): Record<string, number> => {
  try {
    return JSON.parse(localStorage.getItem(BEST) || "{}");
  } catch {
    return {};
  }
};

/** The theme's colours, read as they are now (the games follow the theme). */
export function colors(): Colors {
  const css = getComputedStyle(document.documentElement),
    v = (n: string) => css.getPropertyValue(n).trim();
  return {
    bg: v("--field"),
    grid: v("--line"),
    ink: v("--ink"),
    muted: v("--muted"),
    ok: v("--ok"),
    accent: v("--accent"),
    warn: v("--warn"),
    tracks: ["--track-0", "--track-1", "--track-2", "--track-3"].map(v),
  };
}
export const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
