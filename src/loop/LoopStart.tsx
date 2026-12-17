// Keep going, started: what the message box of a project's new chat shows once that mode is picked. A quiet row under
// the text with the limits as plain choices (rounds, time, who judges, quiet), remembered for the next time; and the
// line that says why a project can't have one.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { Check, ChevronDown, TriangleAlert, VolumeX, X } from "lucide-react";
import type { ModelList } from "../../shared/types";
import { alertsState, askAlerts, judgeOf, keepLoopOpts, type LoopOpts } from "./loop";

const ROUNDS = [6, 12, 20],
  HOURS = [1, 4, 8];

export function LoopStartRow({
  models,
  model,
  opts,
  onOpts,
}: {
  models: ModelList;
  /** The model that builds. */ model: string;
  opts: LoopOpts;
  onOpts: (o: LoopOpts) => void;
}) {
  const { t } = useTranslation("projects");
  const set = (c: Partial<LoopOpts>) => {
    const next = { ...opts, ...c };
    keepLoopOpts(next);
    onOpts(next);
  };
  const [alerts, setAlerts] = useState(alertsState);
  const judge = judgeOf(opts, models, model);
  return (
    <div className="loop-opts">
      <span className="loop-opt" title={t("loopStart.roundsTip")}>
        <span>{t("loopStart.rounds")}</span>
        <span className="loop-seg" role="radiogroup" aria-label={t("loopStart.roundsAria")}>
          {[0, ...ROUNDS].map((n) => (
            <button
              type="button"
              key={n}
              role="radio"
              aria-checked={opts.maxRounds === n}
              className={opts.maxRounds === n ? "on" : ""}
              onClick={() => set({ maxRounds: n })}
            >
              {n || t("loopStart.auto")}
            </button>
          ))}
        </span>
      </span>
      <span className="loop-opt" title={t("loopStart.timeTip")}>
        <span className="loop-seg" role="radiogroup" aria-label={t("loopStart.timeAria")}>
          {HOURS.map((h) => (
            <button
              type="button"
              key={h}
              role="radio"
              aria-checked={opts.maxMinutes === h * 60}
              className={opts.maxMinutes === h * 60 ? "on" : ""}
              onClick={() => set({ maxMinutes: h * 60 })}
            >
              {t("loopStart.hours", { count: h })}
            </button>
          ))}
        </span>
      </span>
      <JudgeMenu models={models} builder={model} value={judge} onChange={(id) => set({ judge: id })} />
      <button
        type="button"
        className={`loop-quiet${opts.quiet ? " on" : ""}`}
        aria-pressed={opts.quiet}
        onClick={() => set({ quiet: !opts.quiet })}
        title={t("loopStart.quietTip")}
      >
        <VolumeX />
        <span>{t("loopStart.quiet")}</span>
      </button>
      {alerts === "ask" && (
        <button
          type="button"
          className="link-btn loop-alerts"
          title={t("loopStart.notifyTip")}
          onClick={() => askAlerts().then(setAlerts)}
        >
          {t("loopStart.notify")}
        </button>
      )}
    </div>
  );
}

/** Who gives the final verdict before it's called done: the model that builds, or another (a menu like the model's). */
function JudgeMenu({
  models,
  builder,
  value,
  onChange,
}: {
  models: ModelList;
  builder: string;
  value: string;
  onChange: (id: string) => void;
}) {
  const { t } = useTranslation("projects");
  const [open, setOpen] = useState(false),
    [find, setFind] = useState(""),
    [up, setUp] = useState(true);
  const wrap = useRef<HTMLDivElement>(null);
  // (To whichever side has more room, as the model's menu; and the room it has, so it stays in the window.)
  useLayoutEffect(() => {
    if (!open || !wrap.current) return;
    const menu = wrap.current.querySelector<HTMLElement>(".menu");
    if (!menu) return;
    const r = wrap.current.getBoundingClientRect();
    const upward = r.top > window.innerHeight - r.bottom;
    setUp(upward);
    const room = Math.max(upward ? r.top - 8 : window.innerHeight - r.bottom - 8, 120);
    menu.style.setProperty("--menu-room", `${room}px`);
    const over = r.left + menu.offsetWidth - (window.innerWidth - 8);
    menu.style.setProperty("--menu-left", over > 0 ? `${-over}px` : "0px");
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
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
  const others = models.models.filter((m) => m.id !== builder),
    words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = others.filter((m) => words.every((w) => `${m.name} ${m.provider}`.toLowerCase().includes(w)));
  const groups = [...new Set(shown.map((m) => m.providerId))];
  const picked = models.models.find((m) => m.id === value);
  const choose = (id: string) => {
    onChange(id);
    setOpen(false);
    setFind("");
  };
  return (
    <div className="menu-wrap loop-judge-wrap" ref={wrap}>
      <button
        type="button"
        className={`loop-judge${open ? " open" : ""}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        title={t("loopStart.judgeTip")}
      >
        {picked ? (
          <Trans
            t={t}
            i18nKey="loopStart.judgedBy"
            values={{ name: picked.name }}
            components={{ s: <span />, b: <b /> }}
          />
        ) : (
          <Trans t={t} i18nKey="loopStart.judgedBySame" components={{ s: <span />, b: <b /> }} />
        )}
        <ChevronDown />
      </button>
      {open && (
        <div className={`menu ${up ? "up" : "down"}`} role="listbox">
          {others.length > 8 && (
            <input
              className="menu-find"
              autoFocus
              placeholder={t("loopStart.findModel")}
              value={find}
              onChange={(e) => setFind(e.target.value)}
            />
          )}
          <div className="menu-list">
            {!words.length && (
              <button
                type="button"
                role="option"
                aria-selected={!value}
                className={`menu-item${!value ? " on" : ""}`}
                onClick={() => choose("")}
              >
                <span className="grow">{t("loopStart.sameModel")}</span>
                {!value ? <Check className="tick" /> : <span className="tick" />}
              </button>
            )}
            {groups.map((g) => {
              const list = shown.filter((m) => m.providerId === g);
              return (
                <div key={g}>
                  <div className="menu-head">
                    <span>{list[0].provider}</span>
                    <small>
                      {list[0].local
                        ? t("loopStart.local")
                        : list[0].place === "network"
                          ? t("loopStart.network")
                          : t("loopStart.online")}
                    </small>
                  </div>
                  {list.map((m) => (
                    <button
                      type="button"
                      key={m.id}
                      role="option"
                      aria-selected={m.id === value}
                      className={`menu-item${m.id === value ? " on" : ""}`}
                      onClick={() => choose(m.id)}
                    >
                      <span className="grow">{m.name}</span>
                      {m.id === value ? <Check className="tick" /> : <span className="tick" />}
                    </button>
                  ))}
                </div>
              );
            })}
            {!shown.length && !!words.length && <div className="menu-empty">{t("loopStart.noModel")}</div>}
          </div>
        </div>
      )}
    </div>
  );
}

/** At the top of the box: this project can't have a chat that keeps going, and what to do about it (as the server
 *  says it; in our own words when it says nothing). */
export function LoopCant({ why, onClose }: { why: string; onClose: () => void }) {
  const { t } = useTranslation("projects");
  return (
    <div className="cp-usage loop-cant" role="alert">
      <TriangleAlert />
      {why.trim() ? (
        <span>
          <Trans t={t} i18nKey="loopCant.why" values={{ why }} components={{ b: <b /> }} />
        </span>
      ) : (
        <span>
          <Trans t={t} i18nKey="loopCant.noGit" components={{ b: <b />, code: <code /> }} />
        </span>
      )}
      <button type="button" title={t("common:actions.close")} onClick={onClose}>
        <X />
      </button>
    </div>
  );
}
