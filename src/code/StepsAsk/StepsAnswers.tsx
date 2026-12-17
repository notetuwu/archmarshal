// In the trail, under a question's step: each question, and what was answered.
import { Check } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { CodeStep } from "../../../shared/code";

/** In the trail, under a question's step: each question, and what was answered (or that it waits, or was skipped). */
export function StepsAnswers({ step }: { step: CodeStep }) {
  const { t } = useTranslation("code");
  return (
    <div className="steps-asked">
      {(step.questions || []).map((q, i) => {
        const a = step.answers?.[q.q];
        return (
          <div key={i} className="cp-ask-done">
            <span className="cp-ask-q">{q.q}</span>
            {a ? (
              <span className="cp-ask-answer">
                <Check /> {a}
              </span>
            ) : (
              <span className="cp-ask-answer none">
                {step.status === "asking"
                  ? t("stepsAsk.waiting")
                  : step.status === "running"
                    ? t("stepsAsk.asking")
                    : t("stepsAsk.notAnswered")}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
