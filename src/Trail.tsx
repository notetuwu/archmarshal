// What an answer did before and between its texts, step by step: it thought, it used a tool, it thought again. Each
// step is a line of its own with a round marker, and a thin line joins the markers.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  BookOpen,
  Brain,
  ChevronRight,
  LoaderCircle,
  Search,
  ShieldQuestion,
  Telescope,
  TriangleAlert,
  Wrench,
} from "lucide-react";
import type { CodeStep } from "../shared/code";
import type { AppInfo, Part } from "../shared/types";
import { StepsCode, stepStays, StepsSummary } from "./code/StepsCode";
import { helperCard, HelperStep } from "./code/Helpers";
import { AppIcon } from "./icons";

/** The parts of an answer that are steps. (Its texts, its cards and a summary of older messages are not.) */
export type StepPart = Extract<Part, { type: "thinking" | "tool" | "research" | "code" }>;
export const isStep = (p: Part): p is StepPart =>
  p.type === "thinking" || p.type === "tool" || p.type === "research" || p.type === "code";
/** A step: the part, its place among the answer's parts, and whether it is what the answer is doing right now. */
export interface Step {
  p: StepPart;
  at: number;
  now: boolean;
}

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
 *  A helper is a card (code/Helpers.tsx), not folded away while it works; with more than HELPERS_OPEN of them the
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

function StepView({
  s: { p, now },
  fresh,
  apps,
  compact = false,
}: {
  s: Step;
  fresh: boolean;
  apps: AppInfo[];
  /** A helper's card is one line. */ compact?: boolean;
}) {
  const { t } = useTranslation("chat");
  const cls = `trail-step${now ? " now" : ""}${fresh ? " fresh" : ""}`;
  if (p.type === "code")
    return helperCard(p) ? (
      <HelperStep step={p} fresh={fresh} compact={compact} />
    ) : (
      <StepsCode step={p} fresh={fresh} />
    );
  if (p.type === "thinking")
    return (
      <div className={cls}>
        <span className="trail-dot">{now ? <LoaderCircle className="spin" /> : <Brain />}</span>
        <details className="trail-body" open={now}>
          <summary>{now ? <span className="dots">{t("trail.thinking")}</span> : t("trail.thought")}</summary>
          <pre className="trail-more">{p.text.trim()}</pre>
        </details>
      </div>
    );
  const failed = p.status === "error";
  if (p.type === "research")
    return (
      <div className={`${cls}${failed ? " error" : ""}`}>
        <span className="trail-dot">
          {now ? <LoaderCircle className="spin" /> : failed ? <TriangleAlert /> : <Telescope />}
        </span>
        <details className="trail-body">
          <summary>
            {now ? (
              <span className="dots">{p.note || t("trail.researching")}</span>
            ) : failed ? (
              p.note ? (
                t("trail.researchFailedWhy", { why: p.note })
              ) : (
                t("trail.researchFailed")
              )
            ) : (
              `${t("trail.searches", { count: p.queries.length })} · ${t("trail.pages", { count: p.sources.length + p.skipped.length })}`
            )}
          </summary>
          <ul className="trail-more">
            {p.queries.map((q, i) => (
              <li key={i}>
                <Search /> {q}
              </li>
            ))}
          </ul>
        </details>
      </div>
    );
  const app = apps.find((a) => a.id === p.app),
    words = `${app ? `${app.name} · ` : ""}${p.label}`;
  return (
    <div className={`${cls}${failed ? " error" : ""}`}>
      <span className="trail-dot">
        {p.status === "asking" ? (
          <ShieldQuestion />
        ) : now ? (
          <LoaderCircle className="spin" />
        ) : failed ? (
          <TriangleAlert />
        ) : p.app === "skills" ? (
          <BookOpen />
        ) : app ? (
          <AppIcon name={app.icon} />
        ) : (
          <Wrench />
        )}
      </span>
      <div className="trail-body line" title={p.note ? `${words} · ${p.note}` : undefined}>
        {p.status === "asking" ? (
          t("trail.asking", { step: words })
        ) : now ? (
          <span className="dots">{words}</span>
        ) : (
          words
        )}
        {p.note && <small> · {p.note}</small>}
      </div>
    </div>
  );
}
