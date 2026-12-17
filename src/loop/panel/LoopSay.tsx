// What a loop's panel says under its strip when it's done, waits for an OK, holds, or stopped (with ways to go on).
import { useTranslation } from "react-i18next";
import { CheckCircle2, Hourglass, Play, ShieldQuestion, TriangleAlert } from "lucide-react";
import type { LoopState } from "../../../shared/loop";
import { loopLikely, metOf, worked } from "../words";
import type { Act } from "./Strip";
import type { Copy, Resume } from "./status";

export function LoopSay({
  l,
  copy,
  words,
  why,
  doing,
  act,
  more,
}: {
  l: LoopState;
  copy?: Copy;
  words: string;
  why: string;
  doing: string;
  act: Act;
  more: Resume;
}) {
  const { t } = useTranslation("projects");
  const met = metOf(l),
    likely = loopLikely(l);
  return (
    <>
      {l.status === "done" && met.done === met.of && (
        <p className="loop-say ok">
          <CheckCircle2 />{" "}
          <span>
            {copy === "merged"
              ? t("loopPanel.done.merged")
              : copy === "discarded"
                ? t("loopPanel.done.discarded")
                : t("loopPanel.done.open")}
          </span>
        </p>
      )}
      {l.status === "waiting" && (
        <p className="loop-say warn">
          <ShieldQuestion /> <span>{why ? t("loopPanel.waitingWhy", { why }) : t("loopPanel.waiting")}</span>
        </p>
      )}
      {l.status === "holding" && (
        <p className="loop-say">
          <Hourglass /> <span>{t("loopPanel.holding", { why })}</span>
        </p>
      )}
      {(l.status === "stopped" || l.status === "failed") && (
        <div className={`loop-say ${likely ? "ok" : "warn"}`}>
          {likely ? (
            <>
              <CheckCircle2 />{" "}
              <span>
                {copy === "merged"
                  ? t("loopPanel.likely.merged")
                  : copy === "discarded"
                    ? t("loopPanel.likely.discarded")
                    : t("loopPanel.likely.open")}
              </span>
            </>
          ) : (
            <>
              <TriangleAlert />{" "}
              <span>
                {why ? t("loopPanel.stoppedWhy", { status: words, why }) : t("loopPanel.stopped", { status: words })}
              </span>
            </>
          )}
          <span className="loop-say-acts">
            <button type="button" className="btn small" disabled={!!doing} onClick={() => act("resume", more)}>
              <Play /> {t("loopPanel.resume")}
            </button>
            <button
              type="button"
              className="btn small"
              disabled={!!doing}
              title={t("loopPanel.moreRoundsTip", { count: l.maxRounds + 6 })}
              onClick={() => act("resume", { ...more, maxRounds: l.maxRounds + 6 })}
            >
              {t("loopPanel.moreRounds")}
            </button>
            <button
              type="button"
              className="btn small"
              disabled={!!doing}
              title={t("loopPanel.moreTimeTip", { time: worked(l.maxMinutes + 120) })}
              onClick={() => act("resume", { ...more, maxMinutes: l.maxMinutes + 120 })}
            >
              {t("loopPanel.moreTime")}
            </button>
          </span>
        </div>
      )}
    </>
  );
}
