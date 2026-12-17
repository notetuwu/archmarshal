// One step of an answer's trail: a thought, a tool used, a research run or a code step, with its round marker.
import { useTranslation } from "react-i18next";
import { BookOpen, Brain, LoaderCircle, Search, ShieldQuestion, Telescope, TriangleAlert, Wrench } from "lucide-react";
import type { AppInfo, Part } from "../shared/types";
import { StepsCode } from "./code/StepsCode";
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

export function StepView({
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
