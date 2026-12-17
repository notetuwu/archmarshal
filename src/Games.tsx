// A small window of games to pass the time while an answer or a plan is being made: Snake, Blocks and Bricks, the
// trip planner's (src/games/ holds its three games as they are; this is the window around them). It floats over the
// page and can be dragged by its top. The best score of each game is kept in this browser.
import { useEffect, useRef, useState } from "react";
import { Pause, Play, RefreshCw, X } from "lucide-react";
import { Blocks } from "./games/blocks";
import { Bricks } from "./games/bricks";
import { H, W, type Colors, type Game } from "./games/game";
import { Snake } from "./games/snake";
import { useTranslation } from "react-i18next";

const BEST = "portal-game-best",
  LAST = "portal-game",
  SPOT = "portal-game-spot";
type Status = "ready" | "playing" | "paused" | "over";
const games: Game[] = [new Snake(), new Blocks(), new Bricks()];
const bests = (): Record<string, number> => {
  try {
    return JSON.parse(localStorage.getItem(BEST) || "{}");
  } catch {
    return {};
  }
};

/** The theme's colours, read as they are now (the games follow the theme). */
function colors(): Colors {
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
const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

export function Games({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation("settings");
  const [game, setGame] = useState(() => games.find((g) => g.id === localStorage.getItem(LAST)) ?? games[0]);
  const [status, setStatus] = useState<Status>("ready");
  const [score, setScore] = useState(0);
  const [spot, setSpot] = useState<{ left: number; top: number } | null>(() => {
    try {
      return JSON.parse(localStorage.getItem(SPOT) || "null");
    } catch {
      return null;
    }
  });
  const canvas = useRef<HTMLCanvasElement>(null);
  const win = useRef<HTMLElement>(null);
  // The loop reads these as they are at each frame.
  const now = useRef({ game, status });
  now.current = { game, status };
  const best = bests()[game.id] || 0;

  useEffect(() => {
    const ctx = canvas.current!.getContext("2d")!;
    let frame = 0,
      last = performance.now();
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
      g.draw(ctx, colors());
      setScore(g.score);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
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

  const choose = (g: Game) => {
    if (g === game) return;
    g.reset();
    localStorage.setItem(LAST, g.id);
    setGame(g);
    setStatus("ready");
  };
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button") || e.button !== 0 || !win.current) return;
    const head = e.currentTarget,
      r = win.current.getBoundingClientRect(),
      dx = e.clientX - r.left,
      dy = e.clientY - r.top;
    head.setPointerCapture(e.pointerId);
    let at = { left: r.left, top: r.top };
    const move = (m: PointerEvent) => {
      at = {
        left: Math.max(8, Math.min(innerWidth - r.width - 8, m.clientX - dx)),
        top: Math.max(8, Math.min(innerHeight - 40, m.clientY - dy)),
      };
      setSpot(at);
    };
    const done = () => {
      head.removeEventListener("pointermove", move);
      head.removeEventListener("pointerup", done);
      head.removeEventListener("pointercancel", done);
      localStorage.setItem(SPOT, JSON.stringify(at));
    };
    head.addEventListener("pointermove", move);
    head.addEventListener("pointerup", done);
    head.addEventListener("pointercancel", done);
  };

  return (
    <section
      className="games"
      ref={win}
      aria-label={t("games.title")}
      style={spot ? { left: spot.left, top: spot.top, right: "auto", bottom: "auto" } : undefined}
    >
      <div className="gm-head" onPointerDown={drag}>
        <div className="gm-tabs" role="tablist">
          {games.map((g) => (
            <button
              key={g.id}
              type="button"
              role="tab"
              className="gm-tab"
              aria-selected={g === game}
              onClick={(e) => {
                e.currentTarget.blur();
                choose(g);
              }}
            >
              {g.title}
            </button>
          ))}
        </div>
        <span className="gm-score">
          {t("games.score", { score })}
          <small>{t("games.best", { best: Math.max(best, score) })}</small>
        </span>
        <button className="icon-btn" type="button" title={t("games.closeTip")} onClick={onClose}>
          <X />
        </button>
      </div>
      <div className="gm-screen">
        <canvas
          ref={canvas}
          width={W}
          height={H}
          onPointerMove={(e) => {
            if (status === "playing")
              game.pointer?.(
                ((e.clientX - e.currentTarget.getBoundingClientRect().left) * W) / e.currentTarget.clientWidth,
              );
          }}
        />
        {status !== "playing" && (
          <div className="gm-over">
            <div className="gm-msg">
              {status === "ready" ? (
                <>
                  <b>{game.title}</b>
                  <span>{best ? t("games.best", { best }) : t("games.noBest")}</span>
                </>
              ) : status === "paused" ? (
                <>
                  <b>{t("games.paused")}</b>
                  <span>{t("games.score", { score })}</span>
                </>
              ) : (
                <>
                  <b>{t("games.over")}</b>
                  <span>
                    {score > 0 && score >= best ? t("games.newBest", { score }) : t("games.scoreBest", { score, best })}
                  </span>
                </>
              )}
            </div>
            <button
              className="btn primary gm-big"
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                start();
              }}
            >
              {status === "over" ? (
                <>
                  <RefreshCw /> {t("games.again")}
                </>
              ) : (
                <>
                  <Play /> {status === "paused" ? t("games.resume") : t("games.start")}
                </>
              )}
            </button>
          </div>
        )}
      </div>
      <div className="gm-foot">
        <button
          className="btn small"
          type="button"
          disabled={status === "ready" || status === "over"}
          onClick={(e) => {
            e.currentTarget.blur();
            if (status === "playing") pause();
            else start();
          }}
        >
          {status === "paused" ? (
            <>
              <Play /> {t("games.resume")}
            </>
          ) : (
            <>
              <Pause /> {t("games.pause")}
            </>
          )}
        </button>
        <span className="gm-hint">{game.hint}</span>
      </div>
    </section>
  );
}
