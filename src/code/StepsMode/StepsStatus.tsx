// The slim line above the message box while an answer is written: what it's doing, for how long, how to stop it,
// and the harness's to-do list.
import { useEffect, useState } from "react";
import { ChevronDown, ListChecks, LoaderCircle, ShieldQuestion } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";
import { formatNumber } from "../../i18n/format";
import type { CodeStep } from "../../../shared/code";
import { StepsChecklist } from "../StepsCode";
import { StrataStuck } from "./StrataStuck";

/** "12s", "2m 5s" (as the language writes them). */
const unit = (n: number, u: string) => formatNumber(n, { style: "unit", unit: u, unitDisplay: "narrow" });
const elapsed = (s: number) =>
  s < 60 ? unit(s, "second") : `${unit(Math.floor(s / 60), "minute")} ${unit(s % 60, "second")}`;

/** Above the message box while an answer is written: a slim line that says what it's doing now, for how long, and how
 *  to stop it; when a step higher up waits to be allowed, it says that instead. The harness's to-do list, when it keeps
 *  one, unfolds above the line (and folds by itself once everything is done). */
export function StepsStatus({
  doing,
  since,
  todos,
  asking,
  question,
  tokS,
  slow,
}: {
  doing: string;
  since: number;
  todos: CodeStep["todos"] | null;
  asking: boolean;
  question: boolean;
  tokS: number;
  /** Strata crawls: why. */ slow: string;
}) {
  const { t } = useTranslation("code");
  const [secs, setSecs] = useState(() => Math.max(0, Math.round((Date.now() - since) / 1000)));
  useEffect(() => {
    const timer = setInterval(() => setSecs(Math.max(0, Math.round((Date.now() - since) / 1000))), 1000);
    return () => clearInterval(timer);
  }, [since]);
  const [open, setOpen] = useState(true);
  const n = todos?.length || 0,
    done = todos?.filter((x) => x.status === "completed").length || 0,
    allDone = n > 0 && done === n;
  useEffect(() => {
    if (allDone) setOpen(false);
  }, [allDone]);
  return (
    <div className="steps-status">
      {slow && !asking && !question && <StrataStuck why={slow} />}
      {todos && n > 0 && open && (
        <div className="steps-status-todo">
          <StepsChecklist todos={todos} live />
        </div>
      )}
      <div className="steps-status-line" role="status">
        {asking ? (
          <button
            type="button"
            className="steps-status-ask"
            title={t("stepsMode.status.askingTip")}
            onClick={() =>
              document.querySelector(".steps-step.asking")?.scrollIntoView({ block: "center", behavior: "smooth" })
            }
          >
            <ShieldQuestion /> <span>{t("stepsMode.status.asking")}</span>
          </button>
        ) : question ? (
          <span className="steps-status-now">
            <ShieldQuestion /> <span>{t("stepsMode.status.question")}</span>
          </span>
        ) : (
          <span className="steps-status-now">
            <LoaderCircle className="spin" /> <span className="dots">{doing}</span>
          </span>
        )}
        <span className="steps-status-time">{elapsed(secs)}</span>
        {tokS > 0 && !asking && !question && (
          <span className="steps-status-rate" title={t("stepsMode.status.rateTip")}>
            {t("stepsMode.status.rate", { rate: formatNumber(tokS) })}
          </span>
        )}
        <span className="steps-status-esc">
          <Trans t={t} i18nKey="stepsMode.status.stop" components={{ kbd: <kbd /> }} />
        </span>
        <span className="steps-fill" />
        {todos && n > 0 && (
          <button
            type="button"
            className="steps-status-count"
            aria-expanded={open}
            title={open ? t("stepsMode.status.todoHideTip") : t("stepsMode.status.todoShowTip")}
            onClick={() => setOpen((o) => !o)}
          >
            <ListChecks />{" "}
            <span className="steps-pin-bar" aria-hidden="true">
              <i style={{ width: `${(done / n) * 100}%` }} />
            </span>{" "}
            {allDone ? t("stepsMode.status.allDone", { count: n }) : t("stepsMode.status.progress", { done, count: n })}{" "}
            <ChevronDown className={open ? "open" : ""} />
          </button>
        )}
      </div>
    </div>
  );
}
