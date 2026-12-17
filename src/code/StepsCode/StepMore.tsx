// What a step of code mode shows when opened: the command and what came back, the change, the to-do list, the
// questions, the plan, the picture; inside the card that asks, when it waits to be allowed.
import { useContext } from "react";
import { TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { CodeStep } from "../../../shared/code";
import { Approval, ApprovalPlan, PlanText } from "../Approval";
import { StepsAnswers } from "../StepsAsk";
import { StepsHost } from "../StepsHost";
import { StepShot } from "../../loop/LoopParts";
import { StepsChecklist } from "./StepsChecklist";
import { changed, shotOf } from "./step-kinds";
import { StepsChange } from "./StepsChange";
import { StepsOutput } from "./StepsOutput";
import { useFullStep } from "./useFullStep";

/** What a step shows when opened. One that waits to be allowed shows it inside the card that asks. */
export function StepMore({ s, approving }: { s: CodeStep; approving: boolean }) {
  const { t } = useTranslation("code");
  const host = useContext(StepsHost);
  // (Long ones come cut with the chat: asked for in full now that it's open.)
  const { output, command, loading } = useFullStep(s);
  const names: Partial<Record<CodeStep["kind"], string>> = {
    run: t("stepsCode.card.run"),
    search: t("stepsCode.card.search"),
    read: t("stepsCode.card.read"),
    web: t("stepsCode.card.web"),
    agent: t("stepsCode.card.agent"),
  };
  const what =
    s.kind === "question" ? (
      <StepsAnswers step={s} />
    ) : s.kind === "todo" && s.todos?.length ? (
      <StepsChecklist todos={s.todos} />
    ) : changed(s) ? (
      <>
        <StepsChange step={s} open={host.open} root={host.folder} />
        {s.status === "error" && output && (
          <StepsOutput title={t("stepsCode.card.output")} output={output} loading={loading} />
        )}
      </>
    ) : command || output ? (
      <StepsOutput
        title={(s.kind === "read" && s.file) || names[s.kind] || s.tool}
        kind={s.kind}
        command={command}
        output={output}
        loading={loading}
        live={s.status === "running" || s.status === "asking"}
      />
    ) : null;
  if (s.kind === "plan")
    return approving ? (
      <ApprovalPlan step={s} />
    ) : s.plan ? (
      <div className="steps-card steps-plan-body">
        <PlanText text={s.plan} />
      </div>
    ) : null;
  if (approving) return <Approval step={s}>{what}</Approval>;
  return (
    <>
      {((s.status === "error" && (s.note || "").length > 48) || s.status === "denied") && s.note && (
        <div className="steps-note">
          <TriangleAlert /> <span>{s.note}</span>
        </div>
      )}
      {what}
      {shotOf(s) && host.chatId && (
        <div className="steps-card steps-shot">
          <StepShot chatId={host.chatId} name={shotOf(s)} all={host.shots} />
        </div>
      )}
    </>
  );
}
