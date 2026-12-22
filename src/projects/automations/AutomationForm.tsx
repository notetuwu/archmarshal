// An automation being written or changed: its name, what starts it, and its steps. Kept only with Save; a click on
// Cancel or Back leaves it as it was.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus, TriangleAlert } from "lucide-react";
import type { AutomationDraft, AutomationStep } from "../../../shared/automations";
import { StartFields } from "./StartFields";
import { StepFields } from "./StepFields";
import { nameOf } from "./words";
import "../automations-form.css";

/** A step with a key of its own, so its fields stay with it when the steps change places. */
type Keyed = { key: number; step: AutomationStep };
let keys = 0;
const keyed = (step: AutomationStep): Keyed => ({ key: ++keys, step });

export function AutomationForm({
  first,
  folder,
  error,
  onSave,
  onCancel,
}: {
  first: AutomationDraft;
  folder: string;
  error: string;
  onSave: (d: AutomationDraft) => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useTranslation("projects");
  const [name, setName] = useState(first.name);
  const [start, setStart] = useState(first.start);
  const [steps, setSteps] = useState<Keyed[]>(() => first.steps.map(keyed));
  const [saving, setSaving] = useState(false);
  const draft: AutomationDraft = { ...first, name, start, steps: steps.map((s) => s.step) };
  const move = (i: number, by: number) =>
    setSteps((all) => {
      const next = [...all];
      [next[i], next[i + by]] = [next[i + by], next[i]];
      return next;
    });
  return (
    <form
      className="pj-auto-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (saving) return;
        setSaving(true);
        await onSave({ ...draft, name: nameOf(draft) });
        setSaving(false);
      }}
    >
      <label className="field">
        <span>{t("automations.form.name")}</span>
        <input value={name} maxLength={80} placeholder={nameOf(draft)} onChange={(e) => setName(e.target.value)} />
      </label>
      <StartFields start={start} folder={folder} onChange={setStart} />
      <div className="pj-auto-part">
        <span className="pj-auto-label">{t("automations.form.steps")}</span>
        {steps.map((s, i) => (
          <StepFields
            key={s.key}
            n={i + 1}
            step={s.step}
            folder={folder}
            onChange={(step) => setSteps((all) => all.map((x) => (x.key === s.key ? { ...x, step } : x)))}
            onUp={i > 0 ? () => move(i, -1) : undefined}
            onDown={i + 1 < steps.length ? () => move(i, 1) : undefined}
            onRemove={steps.length > 1 ? () => setSteps((all) => all.filter((x) => x.key !== s.key)) : undefined}
          />
        ))}
        <button
          type="button"
          className="btn small pj-auto-add"
          onClick={() => setSteps((all) => [...all, keyed({ do: "copy", from: "", to: "" })])}
        >
          <Plus /> {t("automations.form.addStep")}
        </button>
      </div>
      {error && (
        <div className="msg-error">
          <TriangleAlert /> <span>{error}</span>
        </div>
      )}
      <div className="dialog-foot">
        <span className="muted pj-autos-tip">{t("automations.form.asYou")}</span>
        <span className="fill" />
        <button type="button" className="btn" onClick={onCancel}>
          {t("common:actions.cancel")}
        </button>
        <button type="submit" className="btn primary" disabled={saving}>
          {t("common:actions.save")}
        </button>
      </div>
    </form>
  );
}
