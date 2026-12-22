// One step of an automation: what it does, what that needs (paths, a command, a script), and its place among the
// others.
import { useTranslation } from "react-i18next";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import type { AutomationStep, ScriptLang } from "../../../shared/automations";
import { PathField, PickMenu } from "./fields";

const DOES: AutomationStep["do"][] = ["copy", "move", "zip", "delete", "run", "script"];
const LANGS: { id: ScriptLang; name: string }[] = [
  { id: "powershell", name: "PowerShell" },
  { id: "bash", name: "Bash" },
  { id: "python", name: "Python" },
  { id: "node", name: "Node" },
];

/** The same step doing something else, keeping what still fits. */
function become(s: AutomationStep, does: AutomationStep["do"]): AutomationStep {
  const from = "from" in s ? s.from : s.do === "delete" ? s.path : "",
    to = "to" in s && s.do !== "zip" ? s.to : "";
  switch (does) {
    case "copy":
    case "move":
      return { do: does, from, to };
    case "zip":
      return { do: "zip", from, to: "" };
    case "delete":
      return { do: "delete", path: from };
    case "run":
      return { do: "run", command: "" };
    default:
      return { do: "script", lang: "powershell", text: "" };
  }
}

export function StepFields({
  n,
  step: s,
  folder,
  onChange,
  onUp,
  onDown,
  onRemove,
}: {
  n: number;
  step: AutomationStep;
  folder: string;
  onChange: (s: AutomationStep) => void;
  onUp?: () => void;
  onDown?: () => void;
  onRemove?: () => void;
}) {
  const { t } = useTranslation("projects");
  const f = (key: string) => t(`automations.form.${key}`);
  const many = onUp || onDown;
  return (
    <div className="pj-auto-step" role="group" aria-label={t("automations.form.step", { n })}>
      <div className="pj-auto-step-head">
        <PickMenu
          label={f("does")}
          value={s.do}
          items={DOES.map((id) => ({ id, name: t(`automations.does.${id}`) }))}
          onChange={(d) => d !== s.do && onChange(become(s, d))}
        />
        {s.do === "script" && (
          <PickMenu label={f("lang")} value={s.lang} items={LANGS} onChange={(lang) => onChange({ ...s, lang })} />
        )}
        <span className="fill" />
        {many && (
          <>
            <button type="button" className="icon-btn" title={f("up")} disabled={!onUp} onClick={onUp}>
              <ArrowUp />
            </button>
            <button type="button" className="icon-btn" title={f("down")} disabled={!onDown} onClick={onDown}>
              <ArrowDown />
            </button>
          </>
        )}
        {onRemove && (
          <button type="button" className="icon-btn" title={t("common:actions.remove")} onClick={onRemove}>
            <X />
          </button>
        )}
      </div>
      {(s.do === "copy" || s.do === "move" || s.do === "zip") && (
        <div className="pj-auto-two">
          <PathField
            label={f("from")}
            value={s.from}
            placeholder="dist"
            folder={folder}
            onChange={(from) => onChange({ ...s, from })}
          />
          <PathField
            label={s.do === "zip" ? f("zipTo") : f("to")}
            value={s.to}
            placeholder={s.do === "zip" ? "D:\\Backups\\{date}.zip" : "D:\\Server"}
            folder={folder}
            add={s.do === "zip" ? "{date}.zip" : ""}
            onChange={(to) => onChange({ ...s, to })}
          />
        </div>
      )}
      {s.do === "delete" && (
        <PathField
          label={f("path")}
          value={s.path}
          placeholder="dist"
          folder={folder}
          onChange={(path) => onChange({ do: "delete", path })}
        />
      )}
      {s.do === "run" && (
        <input
          className="pj-auto-code"
          aria-label={f("command")}
          value={s.command}
          placeholder="npm run deploy"
          spellCheck={false}
          maxLength={1000}
          onChange={(e) => onChange({ do: "run", command: e.target.value })}
        />
      )}
      {s.do === "script" && (
        <textarea
          className="pj-auto-code"
          aria-label={f("script")}
          value={s.text}
          rows={Math.min(16, Math.max(5, s.text.split("\n").length + 1))}
          spellCheck={false}
          onChange={(e) => onChange({ ...s, text: e.target.value })}
        />
      )}
      <p className="muted pj-auto-hint">{t(`automations.stepHints.${s.do}`)}</p>
    </div>
  );
}
