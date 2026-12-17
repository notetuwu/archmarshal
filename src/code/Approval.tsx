// A step of code mode that waits for the person's OK: a command or a change to a file (a card that names the tool and
// what it will do, shows it, and offers Deny, Always allow and Allow), or a plan to approve before anything changes.
import { useContext, useRef, type ReactNode } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useTranslation } from "react-i18next";
import { Map as MapIcon, ShieldQuestion } from "lucide-react";
import type { CodeAllow, CodeStep } from "../../shared/code";
import { useAnswer, useFocusFirst } from "./approval-answer";
import { StepsHost } from "./StepsHost";

/** `children`: what it wants to do (the command, the change). With the card focused, Enter allows and Esc denies.
 *  What's written in the message box goes along with a Deny, as what to do instead. */
export function Approval({ step, children }: { step: CodeStep; children?: ReactNode }) {
  const { t } = useTranslation("code");
  const host = useContext(StepsHost);
  const { waiting, note, tell } = useAnswer(step);
  const allowBtn = useRef<HTMLButtonElement>(null);
  useFocusFirst(allowBtn);
  const deny = () => {
    const say = host.take?.() || "";
    tell({ allow: false, ...(say ? { say } : {}) });
  };
  return (
    <div
      className="steps-approve"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          deny();
        } else if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement && e.target !== allowBtn.current)) {
          e.preventDefault();
          tell({ allow: true });
        }
      }}
    >
      <div className="steps-approve-head">
        <ShieldQuestion />{" "}
        <b>{step.tool.startsWith("mcp__archmarshal__") ? "Archmarshal" : step.tool || t("approval.tool")}</b>{" "}
        <span>{step.label}</span>
      </div>
      {step.ask && <p className="steps-own">{step.ask}</p>}
      {children}
      {step.note && <div className="steps-why">{step.note}</div>}
      {note && <div className="steps-note">{note}</div>}
      <div className="steps-approve-foot">
        {waiting && <span className="muted dots">{t("approval.sending")}</span>}
        <button
          type="button"
          className="steps-btn quiet"
          disabled={waiting}
          title={t("approval.denyTip")}
          onClick={deny}
        >
          {t("approval.deny")} <kbd>Esc</kbd>
        </button>
        {!step.once && (
          <button
            type="button"
            className="steps-btn"
            disabled={waiting}
            title={t("approval.alwaysTip")}
            onClick={() => tell({ allow: true, always: true })}
          >
            {t("approval.always")}
          </button>
        )}
        <button
          type="button"
          ref={allowBtn}
          className="steps-btn primary"
          disabled={waiting}
          title={t("approval.allowTip")}
          onClick={() => tell({ allow: true })}
        >
          {t("approval.allow")} <kbd>↵</kbd>
        </button>
      </div>
    </div>
  );
}

const MD = { a: ({ node: _node, ...props }: any) => <a {...props} target="_blank" rel="noreferrer" /> };
/** A plan as it reads: Markdown, like an answer's text. */
export function PlanText({ text }: { text: string }) {
  return (
    <div className="md steps-plan-text">
      <Markdown remarkPlugins={[remarkGfm]} components={MD}>
        {text}
      </Markdown>
    </div>
  );
}

/** Plan mode: the plan it wants to carry out, to approve before anything changes. Yes starts it, in the mode picked
 *  (the mode button follows); Keep planning sends it back, with what's written in the message box as what to change. */
export function ApprovalPlan({ step }: { step: CodeStep }) {
  const { t } = useTranslation("code");
  const host = useContext(StepsHost);
  const { waiting, note, tell } = useAnswer(step);
  const first = useRef<HTMLButtonElement>(null);
  useFocusFirst(first);
  const yes = async (then: CodeAllow) => {
    if (await tell({ allow: true, then })) host.onMode?.(then);
  };
  const back = () => {
    const say = host.take?.() || "";
    tell({ allow: false, ...(say ? { say } : {}) });
  };
  return (
    <div
      className="steps-approve steps-plan"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          back();
        }
      }}
    >
      <div className="steps-approve-head">
        <MapIcon /> <b>{t("approval.plan.title")}</b> <span>{t("approval.plan.ask")}</span>
      </div>
      <div className="steps-plan-body">
        <PlanText text={step.plan || step.label} />
      </div>
      {note && <div className="steps-note">{note}</div>}
      <div className="steps-approve-foot">
        {waiting && <span className="muted dots">{t("approval.sending")}</span>}
        <button
          type="button"
          className="steps-btn quiet"
          disabled={waiting}
          title={t("approval.plan.keepTip")}
          onClick={back}
        >
          {t("approval.plan.keep")} <kbd>Esc</kbd>
        </button>
        <button
          type="button"
          className="steps-btn"
          disabled={waiting}
          title={t("approval.plan.askTip")}
          onClick={() => yes("ask")}
        >
          {t("approval.plan.yesAsk")}
        </button>
        <button
          type="button"
          ref={first}
          className="steps-btn primary"
          disabled={waiting}
          title={t("approval.plan.autoTip")}
          onClick={() => yes("edits")}
        >
          {t("approval.plan.yesAuto")}
        </button>
      </div>
    </div>
  );
}
