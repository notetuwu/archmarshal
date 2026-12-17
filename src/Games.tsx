// A small window of games to pass the time while an answer or a plan is being made: Snake, Blocks and Bricks, the
// trip planner's (src/games/ holds its three games as they are; this is the window around them). It floats over the
// page and can be dragged by its top. The best score of each game is kept in this browser.
import { useRef, useState } from "react";
import { Pause, Play, RefreshCw, X } from "lucide-react";
import { H, W } from "./games/game";
import type { Game } from "./games/game";
import { bests, games, LAST } from "./games/shelf";
import { useGamePlay } from "./games/useGamePlay";
import { useWindowSpot } from "./games/useWindowSpot";
import { useTranslation } from "react-i18next";

export function Games({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation("settings");
  const [game, setGame] = useState(() => games.find((g) => g.id === localStorage.getItem(LAST)) ?? games[0]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const win = useRef<HTMLElement>(null);
  const { status, setStatus, score, pause, start } = useGamePlay(game, canvas, win);
  const { spot, drag } = useWindowSpot(win);
  const best = bests()[game.id] || 0;

  const choose = (g: Game) => {
    if (g === game) return;
    g.reset();
    localStorage.setItem(LAST, g.id);
    setGame(g);
    setStatus("ready");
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
