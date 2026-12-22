// What starts an automation: the kind, and what that kind needs (a command, a path, a time), with a line on when
// exactly it counts.
import { useTranslation } from "react-i18next";
import type { AutomationStart } from "../../../shared/automations";
import { PathField, PickMenu } from "./fields";

const FIRST: { [K in AutomationStart["kind"]]: AutomationStart } = {
  command: { kind: "command", command: "npm run build" },
  files: { kind: "files", path: "" },
  turn: { kind: "turn" },
  daily: { kind: "daily", at: "18:00" },
  every: { kind: "every", minutes: 60 },
  hand: { kind: "hand" },
};
const KINDS = Object.keys(FIRST) as AutomationStart["kind"][];

export function StartFields({
  start,
  folder,
  onChange,
}: {
  start: AutomationStart;
  folder: string;
  onChange: (s: AutomationStart) => void;
}) {
  const { t } = useTranslation("projects");
  return (
    <div className="pj-auto-part">
      <span className="pj-auto-label">{t("automations.form.start")}</span>
      <div className="pj-auto-start">
        <PickMenu
          label={t("automations.form.start")}
          value={start.kind}
          items={KINDS.map((id) => ({ id, name: t(`automations.kinds.${id}`) }))}
          onChange={(k) => k !== start.kind && onChange(FIRST[k])}
        />
        {start.kind === "command" && (
          <input
            className="pj-auto-code"
            aria-label={t("automations.form.command")}
            value={start.command}
            placeholder="npm run build"
            spellCheck={false}
            maxLength={500}
            onChange={(e) => onChange({ kind: "command", command: e.target.value })}
          />
        )}
        {start.kind === "daily" && (
          <input
            type="time"
            aria-label={t("automations.form.time")}
            value={start.at}
            onChange={(e) => onChange({ kind: "daily", at: e.target.value })}
          />
        )}
        {start.kind === "every" && (
          <label className="pj-auto-minutes">
            <input
              type="number"
              min={1}
              max={10080}
              value={start.minutes || ""}
              onChange={(e) => onChange({ kind: "every", minutes: Math.round(+e.target.value) })}
            />
            {t("automations.form.minutes")}
          </label>
        )}
      </div>
      {start.kind === "files" && (
        <PathField
          label={t("automations.form.watch")}
          value={start.path}
          placeholder="dist"
          folder={folder}
          onChange={(path) => onChange({ kind: "files", path })}
        />
      )}
      <p className="muted pj-auto-hint">{t(`automations.hints.${start.kind}`)}</p>
    </div>
  );
}
