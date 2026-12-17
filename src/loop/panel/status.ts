// What a loop's panel works out from its state (LoopPanel.tsx): the mark of its strip, the rest of the strip's
// sentence, and what going on takes after it stopped at a limit.
import type { TFunction } from "i18next";
import { CheckCircle2, Hourglass, Pause, Repeat, ShieldQuestion, TriangleAlert } from "lucide-react";
import type { LoopState } from "../../../shared/loop";
import { loopBusy, loopLikely, metOf, roundOf } from "../words";

/** Where the chat's separate copy stands ("open": its changes can be reviewed and brought over). */
export type Copy = "open" | "merged" | "discarded";
/** Going on after a stop: the more rounds or time sent with it. */
export type Resume = { maxRounds?: number; maxMinutes?: number };

/** The strip's mark for how it's going. */
export const markOf = (l: LoopState) =>
  l.status === "done" || loopLikely(l)
    ? CheckCircle2
    : l.status === "waiting"
      ? ShieldQuestion
      : l.status === "holding"
        ? Hourglass
        : l.status === "paused"
          ? Pause
          : l.status === "failed"
            ? TriangleAlert
            : Repeat;

/** Going on after a limit takes more of what ran out. */
export function resumeOf(t: TFunction<"projects">, l: LoopState) {
  const n = roundOf(l);
  const outOfRounds = l.status === "stopped" && n >= l.maxRounds,
    outOfTime = l.status === "stopped" && l.workedMinutes >= l.maxMinutes - 0.5;
  const more = {
    ...(outOfRounds ? { maxRounds: l.maxRounds + 6 } : {}),
    ...(outOfTime ? { maxMinutes: l.maxMinutes + 120 } : {}),
  };
  const goOn =
    l.status === "paused"
      ? t("loopPanel.resume")
      : outOfRounds && outOfTime
        ? t("loopPanel.resumeBoth")
        : outOfRounds
          ? t("loopPanel.resumeRounds")
          : outOfTime
            ? t("loopPanel.resumeTime")
            : t("loopPanel.resume");
  return { more, goOn };
}

/** The rest of the strip's sentence (`why`: the loop's own words for it, loopWords). */
export function hintOf(t: TFunction<"projects">, l: LoopState, why: string, copy?: Copy) {
  const met = metOf(l),
    busy = loopBusy(l);
  return l.status === "done" && met.done < met.of
    ? t("loopPanel.hint.reopened")
    : l.status === "done"
      ? copy === "merged"
        ? t("loopPanel.hint.merged")
        : copy === "discarded"
          ? ""
          : t("loopPanel.hint.review")
      : l.pausing && busy
        ? t("loopPanel.hint.pausing")
        : l.pausing && l.status === "waiting"
          ? why
            ? t("loopPanel.hint.pausingAfterWhy", { why })
            : t("loopPanel.hint.pausingAfter")
          : why;
}
