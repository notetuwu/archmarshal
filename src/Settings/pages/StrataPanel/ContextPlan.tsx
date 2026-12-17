// The line under Strata's Context setting: what Strata's plan says of the chosen size, before a model starts with it.
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { post } from "../../../api";
import { kTokens } from "./words";

/** What Strata's plan says of a context size (server/strata/, contextPlan): only its warnings, as it gives no memory figures. */
interface CtxPlan {
  model: string;
  context: number;
  warnings: string[];
}
const ctxPlans = new Map<number, CtxPlan | null>();
/** Whether Strata answered with a plan before (undefined: not asked yet). Without one (not installed, too old to plan)
 *  the line isn't there, not even "Asking…" for a moment. */
let ctxPlanning: boolean | undefined;
/** The line under the Context row: what Strata says of the chosen size before a model is started with it, asked a
 *  moment after the size last changed (a typed one is not asked on each key). Not there when Strata can't say. */
export function ContextPlan({ context }: { context: number }) {
  const { t } = useTranslation("settings");
  const [plan, setPlan] = useState<CtxPlan | null | "asking">(() => ctxPlans.get(context) ?? null);
  useEffect(() => {
    if (ctxPlans.has(context)) {
      setPlan(ctxPlans.get(context)!);
      return;
    }
    setPlan(ctxPlanning ? "asking" : null);
    let gone = false,
      slow: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(() => {
      // (The first time it's not known whether Strata can plan: "Asking…" only once it takes a moment.)
      slow = setTimeout(() => {
        if (!gone && ctxPlanning !== false) setPlan("asking");
      }, 300);
      post<{ plan: CtxPlan | null }>("/api/strata/context-plan", { context }).then(
        (r) => {
          ctxPlans.set(context, r.plan);
          ctxPlanning = !!r.plan;
          if (!gone) {
            clearTimeout(slow);
            setPlan(r.plan);
          }
        },
        () => {
          if (!gone) {
            clearTimeout(slow);
            setPlan(null);
          }
        },
      );
    }, 600);
    return () => {
      gone = true;
      clearTimeout(timer);
      clearTimeout(slow);
    };
  }, [context]);
  if (!plan) return null;
  // (Only what's worth a word: a warning. That a size is fine, or that it's being asked, goes without saying.)
  if (plan === "asking") return null;
  const size = kTokens(plan.context),
    w = plan.warnings[0];
  if (!w) return null;
  // (Past what the model was trained on, said short; Strata's own words are in the tooltip.)
  const trained = /trained on \((\d+)K\)/i.exec(w)?.[1];
  const text = trained
    ? t("strata.ctxPlan.stretched", { size, model: plan.model, trained })
    : t("strata.ctxPlan.warning", { size, warning: w });
  return (
    <span className="warn small ctx-plan" title={t("strata.ctxPlan.tip", { warnings: plan.warnings.join("\n") })}>
      {text}
      {plan.warnings.length > 1 ? ` ${t("strata.ctxPlan.more", { count: plan.warnings.length - 1 })}` : ""}
    </span>
  );
}
