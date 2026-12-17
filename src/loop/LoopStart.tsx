// Keep going, started: what the message box of a project's new chat shows once that mode is picked. A quiet row under
// the text with the limits as plain choices (rounds, time, who judges, quiet), remembered for the next time; and the
// line that says why a project can't have one.
import { useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { TriangleAlert, VolumeX, X } from "lucide-react";
import type { ModelList } from "../../shared/types";
import { alertsState, askAlerts } from "./alerts";
import { JudgeMenu } from "./JudgeMenu";
import { judgeOf, keepLoopOpts, type LoopOpts } from "./opts";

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
