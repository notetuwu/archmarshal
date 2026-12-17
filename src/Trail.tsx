// What an answer did before and between its texts, step by step: it thought, it used a tool, it thought again. Each
// step is a line of its own with a round marker, and a thin line joins the markers.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight } from "lucide-react";
import type { CodeStep } from "../shared/code";
import type { AppInfo } from "../shared/types";
import { stepStays, StepsSummary } from "./code/StepsCode";
import { helperCard } from "./code/Helpers";
import { StepView, type Step } from "./TrailStep";

export { isStep, type Step, type StepPart } from "./TrailStep";

/** A trail longer than this shows its ends only: the last few steps while the answer is written, the first two and
 *  the last two after. */
const MOST = 6;

/** `live`: the answer is still being written. */
export function Trail({ steps, live, apps }: { steps: Step[]; live: boolean; apps: AppInfo[] }) {
  const { t } = useTranslation("chat");
  const [all, setAll] = useState(false);
  if (steps.some((s) => s.p.type === "code"))
    return <CodeTrail steps={steps} live={live} apps={apps} all={all} setAll={setAll} />;
  const folded = !all && steps.length > MOST,
    hidden = steps.length - 4;
  const head = folded ? (live ? [] : steps.slice(0, 2)) : steps,
    tail = folded ? steps.slice(live ? -4 : -2) : [];
  return (
    <div className="trail">
      {head.map((s) => (
        <StepView key={s.at} s={s} fresh={live} apps={apps} />
      ))}
      {folded && (
        <div className="trail-step fold">
          <span className="trail-dot" aria-hidden="true">
            …
          </span>
          <div className="trail-body">
            <button type="button" onClick={() => setAll(true)}>
              {live ? t("trail.earlier", { count: hidden }) : t("trail.more", { count: hidden })}
            </button>
          </div>
        </div>
      )}
      {tail.map((s) => (
        <StepView key={s.at} s={s} fresh={live} apps={apps} />
      ))}
    </div>
  );
}

/** In code mode an answer does dozens of things in a row. While it's written, the last of them show under "12 earlier
 *  steps"; once it's whole, the run is one line that says what was done ("Read 9 files, edited 2 files, ran 6
 *  commands") and opens to all of it. A step that waits for the person, or that didn't work, is never folded away.
 *  A helper is a card (code/Helpers/), not folded away while it works; with more than HELPERS_OPEN of them the
 *  finished ones are a line each, and once the answer is whole all of them are (a click opens one again). */
const CODE_LAST = 6,
  CODE_MOST = 4,
  HELPERS_OPEN = 4;
function CodeTrail({
  steps,
  live,
  apps,
  all,
  setAll,
}: {
  steps: Step[];
  live: boolean;
  apps: AppInfo[];
  all: boolean;
  setAll: (all: boolean) => void;
}) {
  const { t } = useTranslation("chat");
  const stays = (s: Step) => s.p.type === "code" && (stepStays(s.p) || (helperCard(s.p) && s.p.status === "running"));
  const many = steps.filter((s) => s.p.type === "code" && helperCard(s.p)).length > HELPERS_OPEN;
  const view = (s: Step) => (
    <StepView
      key={s.at}
      s={s}
      fresh={live}
      apps={apps}
      compact={!live || (many && !(s.p.type === "code" && s.p.status === "running"))}
    />
  );
  if (live) {
    const early = all || steps.length <= CODE_LAST + 1 ? [] : steps.slice(0, -CODE_LAST),
      kept = early.filter(stays),
      hidden = early.length - kept.length;
    return (
      <div className="trail steps-trail">
        {hidden > 0 && (
          <div className="trail-step fold">
            <span className="trail-dot" aria-hidden="true">
              …
            </span>
            <div className="trail-body">
              <button type="button" onClick={() => setAll(true)}>
                {t("trail.earlier", { count: hidden })}
              </button>
            </div>
          </div>
        )}
        {(hidden > 0 ? kept : early).map(view)}
        {steps.slice(early.length).map(view)}
      </div>
    );
  }
  if (steps.length <= CODE_MOST) return <div className="trail steps-trail">{steps.map(view)}</div>;
  const code = steps.flatMap((s) => (s.p.type === "code" ? [s.p as CodeStep] : []));
  return (
    <div className="trail steps-trail">
      <div className={`trail-step fold steps-sum${all ? " open" : ""}`}>
        <span className="trail-dot" aria-hidden="true">
          …
        </span>
        <div className="trail-body">
          <button
            type="button"
            aria-expanded={all}
            title={all ? t("trail.collapseTip") : t("trail.expandTip")}
            onClick={() => setAll(!all)}
          >
            <span>
              <StepsSummary steps={code} />
            </span>
            <ChevronRight />
          </button>
        </div>
      </div>
      {(all ? steps : steps.filter(stays)).map(view)}
    </div>
  );
}
