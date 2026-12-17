// The slim strip at the top of a loop's panel: how it's going in words, the round, how much of the list is met, how
// long it has worked, with Pause, Go on and Stop; a click on it opens or shuts the panel (LoopPanel.tsx).
import { Trans, useTranslation } from "react-i18next";
import { ChevronDown, LoaderCircle, Pause, Play, Square, VolumeX } from "lucide-react";
import type { LoopState } from "../../../shared/loop";
import { loopBusy, loopOpen, metOf, roundOf, worked } from "../words";
import { markOf, type Resume } from "./status";

export type Act = (what: "pause" | "resume" | "stop", more?: Resume) => void;

export function Strip({
  l,
  open,
  toggle,
  words,
  hint,
  looking,
  toApproval,
  loud,
  toggleLoud,
  doing,
  act,
  more,
  goOn,
}: {
  l: LoopState;
  open: boolean;
  toggle: () => void;
  words: string;
  hint: string;
  looking: boolean;
  /** "Show it": to the step that waits. */ toApproval: () => Promise<void>;
  loud: boolean;
  toggleLoud: () => void;
  /** What's being done to it now ("": nothing). */ doing: string;
  act: Act;
  more: Resume;
  goOn: string;
}) {
  const { t } = useTranslation("projects");
  const n = roundOf(l),
    met = metOf(l),
    busy = loopBusy(l),
    over = !loopOpen(l);
  /** What it's doing right now, in its own sentence, when it says (it is the strip's main words while it works). */
  const saying = busy && !l.pausing ? (l.doing || "").trim() : "";
  const Mark = markOf(l);
  return (
    <div
      className="loop-strip"
      role="button"
      tabIndex={0}
      aria-expanded={open}
      title={open ? t("loopPanel.collapseTip") : t("loopPanel.expandTip")}
      onClick={toggle}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          toggle();
        }
      }}
    >
      <span className="loop-mark">{busy && l.status !== "holding" ? <LoaderCircle className="spin" /> : <Mark />}</span>
      {saying ? (
        <span className="loop-status doing" title={t("loop.statusWhy", { status: words, why: saying })}>
          <b>{saying}</b>
        </span>
      ) : (
        <span className="loop-status" title={hint ? t("loop.statusWhy", { status: words, why: hint }) : words}>
          <b>{words}</b>
          {hint && <span>: {hint}</span>}
        </span>
      )}
      {l.status === "waiting" && (
        <button
          type="button"
          className="btn small loop-show"
          disabled={looking}
          onClick={(e) => {
            e.stopPropagation();
            void toApproval();
          }}
        >
          {looking && <LoaderCircle className="spin" />}
          {t("loopPanel.showStep")}
        </button>
      )}
      {n > 0 && (
        <span className="loop-round">
          <Trans t={t} i18nKey="loopPanel.round" values={{ n, max: l.maxRounds }} components={{ s: <span /> }} />
        </span>
      )}
      {met.of > 0 && (
        <span className="loop-met" title={t("loopPanel.metTip", { done: met.done, count: met.of })}>
          <span className="loop-bar" aria-hidden="true">
            <i style={{ width: `${(met.done / met.of) * 100}%` }} />
          </span>
          <Trans t={t} i18nKey="loopPanel.met" values={{ done: met.done, of: met.of }} components={{ s: <span /> }} />
        </span>
      )}
      {l.workedMinutes >= 1 && (
        <span
          className="loop-time"
          title={t("loopPanel.timeTip", { worked: worked(l.workedMinutes), max: worked(l.maxMinutes) })}
        >
          {worked(l.workedMinutes)}
        </span>
      )}
      <span className="loop-fill" />
      <span className="loop-acts" onClick={(e) => e.stopPropagation()}>
        {l.quiet && (
          <button
            type="button"
            className={`icon-btn${loud ? "" : " on"}`}
            aria-pressed={!loud}
            title={loud ? t("loopPanel.hideQuietTip") : t("loopPanel.showQuietTip")}
            onClick={toggleLoud}
          >
            <VolumeX />
          </button>
        )}
        {(busy || l.status === "waiting") && (
          <button
            type="button"
            className="icon-btn"
            disabled={!!doing || !!l.pausing}
            title={l.pausing ? t("loopPanel.pausingTip") : t("loopPanel.pauseTip")}
            onClick={() => act("pause")}
          >
            {doing === "pause" ? <LoaderCircle className="spin" /> : <Pause />}
          </button>
        )}
        {(l.status === "paused" ||
          l.status === "stopped" ||
          l.status === "failed" ||
          (l.status === "done" && met.done < met.of)) && (
          <button
            type="button"
            className="icon-btn"
            disabled={!!doing}
            title={l.status === "done" ? t("loopPanel.resumeReopenedTip") : goOn}
            onClick={() => act("resume", more)}
          >
            {doing === "resume" ? <LoaderCircle className="spin" /> : <Play />}
          </button>
        )}
        {!over && (
          <button
            type="button"
            className="icon-btn"
            disabled={!!doing}
            title={t("loopPanel.stopTip")}
            onClick={() => act("stop")}
          >
            {doing === "stop" ? <LoaderCircle className="spin" /> : <Square />}
          </button>
        )}
      </span>
      <ChevronDown className={`loop-chev${open ? " open" : ""}`} aria-hidden="true" />
    </div>
  );
}
