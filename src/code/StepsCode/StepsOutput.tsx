// A step's output as a card: the command the way a terminal shows it, and what came back, folded when long.
import { useMemo, useState } from "react";
import { Check, Copy, FileText } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { CodeStep } from "../../../shared/code";
import { useCopy } from "../../CodeBlock";
import { cleanOutput } from "../StepsDiff";
import { ICONS } from "./step-kinds";

/** Output longer than this many lines is folded: a command shows its end (where the result is), anything else its start. */
const FOLD = 14;
/** A card with a head that names it ("Command"), the command the way a terminal shows it ("$ npm test") or what was
 *  searched for, and under a hairline what came back. */
export function StepsOutput({
  title,
  kind,
  command,
  output,
  live,
  loading,
}: {
  title: string;
  kind?: CodeStep["kind"];
  command?: string;
  output?: string;
  live?: boolean;
  /** Its full texts are still being asked for (it shows them cut meanwhile; nothing to copy or unfold yet). */
  loading?: boolean;
}) {
  const { t } = useTranslation("code");
  const shell = kind === "run",
    Icon = (kind && ICONS[kind]) || FileText;
  const text = useMemo(() => cleanOutput(output || ""), [output]);
  const lines = useMemo(() => (text ? text.split("\n") : []), [text]);
  const [all, setAll] = useState(false);
  const [copied, copy] = useCopy(command || text);
  const long = !loading && lines.length > FOLD + 4,
    cut = long && !all;
  const shown = !cut ? text : (shell ? lines.slice(-FOLD) : lines.slice(0, FOLD)).join("\n");
  const more = long && (
    <button type="button" className="steps-all" onClick={() => setAll((a) => !a)}>
      {all ? t("stepsCode.showLess") : t("stepsCode.showAll", { count: lines.length })}
    </button>
  );
  return (
    <div className={`steps-card steps-term${shell ? " shell" : ""}`}>
      <div className="steps-card-head">
        <Icon />
        <span className="steps-card-name">{title}</span>
        <button
          type="button"
          className="icon-btn"
          title={copied ? t("common:actions.copied") : command ? t("stepsCode.copyCommand") : t("common:actions.copy")}
          onClick={copy}
          disabled={loading}
        >
          {copied ? <Check /> : <Copy />}
        </button>
      </div>
      {command && (
        <div className="steps-cmd">
          {shell && (
            <span className="steps-prompt" aria-hidden="true">
              $
            </span>
          )}
          <pre>{command}</pre>
        </div>
      )}
      {shell && more}
      {text ? (
        <pre className={`steps-out${cut ? (shell ? " cut-top" : " cut") : ""}`} aria-busy={loading || undefined}>
          {shown}
        </pre>
      ) : shell && !live ? (
        <div className="steps-none">{t("stepsCode.noOutput")}</div>
      ) : null}
      {!shell && more}
    </div>
  );
}
