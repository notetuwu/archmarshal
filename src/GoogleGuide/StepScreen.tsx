// One screen of the Google guide: where it is among the steps, the step itself, what went wrong, and the way on.
import { useTranslation } from "react-i18next";
import { TriangleAlert } from "lucide-react";
import type { Step } from "./steps";

interface Props {
  steps: Step[];
  /** The step shown, by its place in steps. */
  i: number;
  note: string;
  go: (to: string) => void;
  /** Back from the first step: to the choice of how much help. */
  toStart: () => void;
  /** Every setup step can be shown (a client is saved and only what's needed shows), and how. */
  canShowAll: boolean;
  showAll: () => void;
  connected: boolean;
  close: () => void;
}

export function StepScreen({ steps, i, note, go, toStart, canShowAll, showAll, connected, close }: Props) {
  const { t } = useTranslation("settings");
  const step = steps[i],
    last = i === steps.length - 1;
  return (
    <>
      <p className="wz-for">{t("guide.stepOf", { step: i + 1, count: steps.length })}</p>
      <div className="wz-bar">
        {steps.map((x, n) => (
          <button
            type="button"
            key={x.id}
            className={`wz-dot${n < i ? " past" : n === i ? " on" : ""}`}
            title={x.title}
            onClick={() => go(x.id)}
          />
        ))}
      </div>
      <h3>{step.title}</h3>
      <div className="wz-body">{step.body}</div>
      {note && (
        <span className="warn wz-note">
          <TriangleAlert /> {note}
        </span>
      )}
      <div className="wz-acts">
        <button
          type="button"
          className="btn"
          onClick={() => {
            if (i) go(steps[i - 1].id);
            else toStart();
          }}
        >
          {t("common:actions.back")}
        </button>
        {canShowAll && (
          <button type="button" className="link-btn" onClick={showAll}>
            {t("guide.allSteps")}
          </button>
        )}
        <span className="fill" />
        {last ? (
          <button type="button" className={`btn${connected ? " primary" : ""}`} onClick={close}>
            {connected ? t("guide.done") : t("common:actions.close")}
          </button>
        ) : (
          <button
            type="button"
            className="btn primary"
            onClick={async () => {
              if (step.next && !(await step.next())) return;
              go(steps[i + 1].id);
            }}
          >
            {t("guide.next")}
          </button>
        )}
      </div>
    </>
  );
}
