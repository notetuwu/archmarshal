// The games window's play: the frame loop that moves and draws the game, the keys, and pausing when the page is
// left or something else on it is clicked.
import { useEffect, useRef, useState, type RefObject } from "react";
import { H, W, type Game } from "./game";
import { BEST, bests, colors, typing, type Status } from "./shelf";

/** Plays `game` on `canvas`; `win` is the window (a click outside it pauses). */
export function useGamePlay(
  game: Game,
  canvas: RefObject<HTMLCanvasElement | null>,
  win: RefObject<HTMLElement | null>,
) {
  const [status, setStatus] = useState<Status>("ready");
  const [score, setScore] = useState(0);
  // The loop reads these as they are at each frame.
  const now = useRef({ game, status });
  now.current = { game, status };

  useEffect(() => {
    const ctx = canvas.current!.getContext("2d")!;
    let frame = 0,
      last = performance.now(),
      shownScore = -1;
    // The theme's colours are read once, and again only when the theme changes (it's set on the root element, or
    // follows the system's light or dark): reading them each frame made the browser work out the styles 60 times a second.
    let paint: ReturnType<typeof colors> | null = null;
    const anew = () => (paint = null);
    const themed = new MutationObserver(anew);
    themed.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "class", "data-scheme"] });
    const dark = matchMedia("(prefers-color-scheme: dark)");
    dark.addEventListener("change", anew);
    const loop = (t: number) => {
      const { game: g, status: s } = now.current;
      if (s === "playing") {
        g.update(Math.min(50, t - last));
        if (g.over) {
          const all = bests();
          if (g.score > (all[g.id] || 0)) {
            all[g.id] = g.score;
            localStorage.setItem(BEST, JSON.stringify(all));
          }
          setStatus("over");
        }
      }
      last = t;
      const dpr = window.devicePixelRatio || 1;
      if (canvas.current!.width !== W * dpr) {
        canvas.current!.width = W * dpr;
        canvas.current!.height = H * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      g.draw(ctx, (paint ??= colors()));
      if (g.score !== shownScore) setScore((shownScore = g.score));
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame);
      themed.disconnect();
      dark.removeEventListener("change", anew);
    };
  }, []);

  const pause = () => {
    // A key held when the game stops is never seen released: let go of it.
    for (const code of ["ArrowLeft", "ArrowRight", "KeyA", "KeyD"]) now.current.game.keyUp?.(code);
    setStatus((s) => (s === "playing" ? "paused" : s));
  };
  const start = () => {
    if (now.current.status === "over") now.current.game.reset();
    setStatus("playing");
  };

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      const { game: g, status: s } = now.current;
      // Space pauses and resumes while playing; otherwise only when nothing else on the page has the keyboard.
      const mine = e.target === document.body || !!win.current?.contains(e.target as Node);
      if (e.code === "Space" && (s === "playing" || mine)) {
        e.preventDefault();
        e.stopPropagation();
        if (s === "playing") pause();
        else start();
        return;
      }
      if (s === "playing" && g.key(e.code)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const up = (e: KeyboardEvent) => now.current.game.keyUp?.(e.code);
    // Doing something else on the page, or leaving it, pauses the game; the keys go back to the page.
    const away = (e: PointerEvent) => {
      if (!win.current?.contains(e.target as Node)) pause();
    };
    const hidden = () => {
      if (document.hidden) pause();
    };
    addEventListener("keydown", down, true);
    addEventListener("keyup", up, true);
    addEventListener("blur", pause);
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      removeEventListener("keydown", down, true);
      removeEventListener("keyup", up, true);
      removeEventListener("blur", pause);
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, []);

  return { status, setStatus, score, pause, start };
}
