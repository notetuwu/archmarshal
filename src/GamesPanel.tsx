// Settings → Local models → Game mode (server/games.ts): the switch, what it's doing now, the programs that count as
// games besides the ones Steam and Windows know, and the ones that never do.
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, Joystick, LoaderCircle, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api, post, put } from "./api";
import type { SettingsView } from "../shared/types";

export interface GamesNow {
  supported: boolean;
  on: boolean;
  held: boolean;
  name: string;
  key: string;
  byHand: boolean;
  ending: boolean;
  waiting: string;
  back: string;
}
type Games = SettingsView["games"];
const short = (p: string) => p.split(/[\\/]/).pop() || p;

/** What game mode is doing, kept up to date while shown. */
export function useGames(): [GamesNow | null, () => void] {
  const [now, setNow] = useState<GamesNow | null>(null);
  const look = useCallback(() => {
    api<GamesNow>("/api/games").then(setNow, () => {});
  }, []);
  useEffect(() => {
    look();
    const t = setInterval(look, 3000);
    return () => clearInterval(t);
  }, [look]);
  return [now, look];
}

export function GamesPanel({
  games,
  onSaved,
  onNote,
}: {
  games: Games;
  onSaved: (s: SettingsView) => void;
  onNote: (note: string) => void;
}) {
  const { t } = useTranslation("settings");
  const [now, look] = useGames();
  const [typed, setTyped] = useState("");
  const [open, setOpen] = useState(false),
    [programs, setPrograms] = useState<{ name: string; path: string }[] | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const save = (patch: Partial<Games>) =>
    put<SettingsView>("/api/settings", { games: patch }).then(
      (s) => {
        onSaved(s);
        onNote(t("common:actions.saved"));
      },
      (e) => onNote((e as Error).message),
    );
  const without = (list: string[], p: string) => list.filter((x) => x.toLowerCase() !== p.toLowerCase());
  // (One added is no longer kept out, and the other way round.)
  const add = (p: string) => {
    const at = p.trim().replace(/^"|"$/g, "");
    if (at) void save({ extra: [...without(games.extra, at), at], not: without(games.not, at) });
    setTyped("");
    setOpen(false);
  };
  const never = (p: string) =>
    void save({ not: [...without(games.not, p), p], extra: without(games.extra, p) }).then(look);
  useEffect(() => {
    if (!open) return;
    setPrograms(null);
    api<{ name: string; path: string }[]>("/api/games/running").then(setPrograms, () => setPrograms([]));
    const away = (e: Event) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", esc, true);
    };
  }, [open]);
  const fresh = programs?.filter((p) => !games.extra.some((x) => x.toLowerCase() === p.path.toLowerCase()));
  const list = (items: string[], from: "extra" | "not") => (
    <div className="rows">
      {items.map((p) => (
        <div className="src" key={p}>
          <b>{short(p)}</b>
          {short(p) !== p && <small title={p}>{p}</small>}
          <span className="row end">
            <button
              className="icon-btn"
              title={t("gameMode.removeTip", { name: short(p) })}
              onClick={() => void save({ [from]: without(games[from], p) })}
            >
              <X />
            </button>
          </span>
        </div>
      ))}
    </div>
  );

  return (
    <>
      <p className="lead">{t("gameMode.lead")}</p>
      <div className="box">
        <div className="box-head">
          <b>{now?.on ? now.name || t("gameMode.byHand") : t("gameMode.none")}</b>
          <span className={`state${now?.held ? " up" : ""}`}>
            {!now
              ? ""
              : now.held
                ? now.waiting
                  ? t("gameMode.waiting")
                  : now.ending
                    ? t("gameMode.ending")
                    : t("gameMode.held")
                : now.on
                  ? t("gameMode.loaded")
                  : t("gameMode.off")}
          </span>
        </div>
        <div className="row">
          {now?.on && !now.held && now.byHand !== true ? null : (
            <button
              className="btn"
              onClick={() =>
                post("/api/games/now", { on: !now?.on })
                  .catch(() => {})
                  .finally(look)
              }
            >
              <Joystick /> {now?.on ? t("gameMode.end") : t("gameMode.start")}
            </button>
          )}
          {now?.on && now.key && (
            <button className="btn" title={t("gameMode.notGameTip", { name: now.name })} onClick={() => never(now.key)}>
              {t("gameMode.notGame")}
            </button>
          )}
        </div>
        {now && !now.supported ? (
          <span className="muted small">{t("gameMode.windowsOnly")}</span>
        ) : (
          <>
            <label className="check">
              <input
                type="checkbox"
                checked={games.on}
                onChange={(e) => void save({ on: e.target.checked }).then(look)}
              />{" "}
              {t("gameMode.auto")}
            </label>
            <label className="check">
              <input type="checkbox" checked={games.stop} onChange={(e) => void save({ stop: e.target.checked })} />{" "}
              {t("gameMode.stop")}
            </label>
          </>
        )}
      </div>

      {now?.supported !== false && (
        <>
          <h2>{t("gameMode.programs")}</h2>
          <div className="box">
            <span className="muted">{t("gameMode.programsAbout")}</span>
            {games.extra.length > 0 && list(games.extra, "extra")}
            <div className="row games-add">
              <input
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    add(typed);
                  }
                }}
                placeholder="C:\Games\game.exe"
                aria-label={t("gameMode.pathAria")}
                spellCheck={false}
              />
              <button className="btn" disabled={!typed.trim()} onClick={() => add(typed)}>
                {t("gameMode.add")}
              </button>
              <div className="menu-wrap" ref={wrap}>
                <button className="btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
                  {t("gameMode.pick")} <ChevronDown />
                </button>
                {open && (
                  <div className="menu up games-menu" role="menu">
                    {!fresh ? (
                      <span className="menu-head">
                        <LoaderCircle className="spin" />
                      </span>
                    ) : fresh.length ? (
                      fresh.map((p) => (
                        <button
                          key={p.path}
                          type="button"
                          role="menuitem"
                          className="menu-item"
                          title={p.path}
                          onClick={() => add(p.path)}
                        >
                          <span>{p.name}</span>
                        </button>
                      ))
                    ) : (
                      <span className="menu-head">{t("gameMode.pickNone")}</span>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
          {games.not.length > 0 && (
            <>
              <h2>{t("gameMode.never")}</h2>
              <div className="box">{list(games.not, "not")}</div>
            </>
          )}
        </>
      )}
    </>
  );
}
