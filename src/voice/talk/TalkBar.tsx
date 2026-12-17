// The quiet bar over the message box while conversation mode is on: what it's doing, who's talked with
// (TalkWith.tsx), the tasks (TalkTasks.tsx), and Stop, Mute and Leave.
import type { RefObject } from "react";
import { LoaderCircle, Mic, MicOff, Square, TriangleAlert, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ModelList } from "../../../shared/types";
import type { TalkPrefs } from "./prefs";
import type { Shown } from "./status";
import { TalkTasks } from "./TalkTasks";
import { Meter } from "./TalkParts";
import { TalkWith } from "./TalkWith";
import type { Task } from "./types";

export interface TalkBarProps {
  barEl: RefObject<HTMLDivElement | null>;
  shown: Shown;
  active: boolean;
  p: TalkPrefs;
  phase: string;
  /** The listener's trouble, and what would put it right. */
  hear: { s: string; fix?: "settings" | "retry" } | null;
  note: string;
  nameOf: (id: string) => string;
  talker: string;
  model: string;
  models: ModelList;
  /** The microphone the browser picked, as it names it. */
  device: string | undefined;
  /** Takes the microphone back from another conversation. */
  takeBack: () => void;
  onOpenSettings: () => void;
  setRetry: (f: (n: number) => number) => void;
  shownTasks: Task[];
  openChat: (chatId: string) => void;
  textOnly: boolean;
  setTextOnly: (on: boolean) => void;
  speaking: boolean;
  busy: boolean;
  stopAll: () => void;
  muted: boolean;
  setMuted: (f: (m: boolean) => boolean) => void;
  leave: () => void;
}

export function TalkBar(b: TalkBarProps) {
  const { t } = useTranslation("voice");
  const { barEl, active, p, phase, hear, note, nameOf, talker, model, models, device, onOpenSettings, setRetry } = b;
  const { shownTasks, openChat, textOnly, setTextOnly, speaking, busy, stopAll, muted, setMuted } = b;
  const [Icon, words, metered] = b.shown;
  const err = hear?.s === "error";
  return (
    <div className="talk-bar" ref={barEl} role="status" aria-live="polite">
      <span
        className={`talk-now${metered || phase ? " rec" : ""}${err || Icon === TriangleAlert ? " warn" : ""}`}
        title={`${t("talk.withTip", { talker: nameOf(talker), model: nameOf(model) })}${device ? `\n${t("talk.deviceTip", { device })}` : ""}`}
      >
        <Icon className={Icon === LoaderCircle ? "spin" : undefined} />
        {metered && <Meter />} <span className="talk-words">{words}</span>
      </span>
      {active && <TalkWith p={p} talker={talker} model={model} models={models} nameOf={nameOf} />}
      {!active && (
        <button type="button" className="link-btn" onClick={b.takeBack}>
          {t("talk.talkHere")}
        </button>
      )}
      {active &&
        ((err && hear?.fix === "settings") || (!err && Icon === TriangleAlert && note === t("input.notInstalled"))) && (
          <button type="button" className="link-btn" onClick={onOpenSettings}>
            {t("talk.openSettings")}
          </button>
        )}
      {active && err && hear?.fix === "retry" && (
        <button type="button" className="link-btn" onClick={() => setRetry((n) => n + 1)}>
          {t("common:actions.tryAgain")}
        </button>
      )}
      {shownTasks.length > 0 && <TalkTasks tasks={shownTasks} openChat={openChat} />}
      {textOnly && (
        <button
          type="button"
          className="link-btn talk-mute"
          title={t("talk.installVoiceTip")}
          onClick={() => {
            setTextOnly(false);
            onOpenSettings();
          }}
        >
          {t("talk.installVoice")}
        </button>
      )}
      <span className="fill" />
      {active && (speaking || busy) && (
        <button
          type="button"
          className="icon-btn"
          title={p.always ? t("talk.stopKeyTip") : t("talk.stopTip")}
          onClick={stopAll}
        >
          <Square />
        </button>
      )}
      {active && p.always && !err && (
        <button
          type="button"
          className={`icon-btn${muted ? " on" : ""}`}
          aria-pressed={muted}
          title={muted ? t("talk.unmute") : t("talk.mute")}
          onClick={() => setMuted((m) => !m)}
        >
          {muted ? <MicOff /> : <Mic />}
        </button>
      )}
      <button type="button" className="btn small" title={t("talk.leaveTip")} onClick={b.leave}>
        <X /> {t("talk.leave")}
      </button>
    </div>
  );
}
