// One automation in the list: its switch, its name, what starts it and how its last run went (which opens to what it
// printed), and Run or Stop, Edit and Delete.
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight, LoaderCircle, Pencil, Play, Square, Trash2, TriangleAlert } from "lucide-react";
import type { Automation, AutomationRun } from "../../../shared/automations";
import { api } from "../../api";
import { StepsOutput } from "../../code/StepsCode";
import { runAutomation, stopAutomation, switchAutomation } from "./store";
import { bad, runWords, startWords } from "./words";

export function AutomationRow({
  project,
  automation: a,
  last,
  tell,
  onEdit,
  onDelete,
}: {
  project: string;
  automation: Automation;
  last?: AutomationRun;
  tell: (what: () => Promise<unknown>) => Promise<boolean>;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation("projects");
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState<AutomationRun | null>(null);
  const running = last?.state === "running",
    failed = bad(last),
    byHand = a.start.kind === "hand";
  // What it printed is fetched when it's opened, and again while it runs.
  useEffect(() => {
    if (!open || !last) return;
    let over = false,
      timer = 0;
    const get = () =>
      api<AutomationRun>(`/api/projects/${project}/automations/${a.id}/last`).then(
        (r) => {
          if (over) return;
          setFull(r);
          if (r.state === "running") timer = window.setTimeout(get, 1000);
        },
        () => {},
      );
    void get();
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [open, last?.id, last?.state, project, a.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const here = full?.id === last?.id ? full : null;
  return (
    <div className={`pj-auto${a.on || byHand ? "" : " off"}`}>
      <div className="pj-auto-line">
        <button
          type="button"
          className={`pj-auto-switch${a.on && !byHand ? " on" : ""}`}
          role="switch"
          aria-checked={a.on && !byHand}
          disabled={byHand}
          title={byHand ? t("automations.starts.hand") : a.on ? t("automations.switchOff") : t("automations.switchOn")}
          onClick={() => tell(() => switchAutomation(project, a.id, !a.on))}
        >
          <i />
        </button>
        <div className="pj-auto-what">
          <button type="button" className="pj-auto-name" title={t("automations.editTip")} onClick={onEdit}>
            {a.name}
          </button>
          <small>
            <span>{startWords(a.start)}</span>
            {last && (
              <button
                type="button"
                className={`pj-auto-ran${failed ? " warn" : ""}${open ? " open" : ""}`}
                aria-expanded={open}
                title={open ? t("automations.hideOutput") : t("automations.showOutput")}
                onClick={() => setOpen((o) => !o)}
              >
                {running ? <LoaderCircle className="spin" /> : failed && <TriangleAlert />}
                {runWords(last)}
                <ChevronRight />
              </button>
            )}
          </small>
        </div>
        {running ? (
          <button
            type="button"
            className="icon-btn"
            title={t("common:actions.stop")}
            onClick={() => tell(() => stopAutomation(project, a.id))}
          >
            <Square />
          </button>
        ) : (
          <button
            type="button"
            className="icon-btn"
            title={t("automations.run")}
            onClick={() => tell(() => runAutomation(project, a.id))}
          >
            <Play />
          </button>
        )}
        <button type="button" className="icon-btn" title={t("common:actions.edit")} onClick={onEdit}>
          <Pencil />
        </button>
        <button type="button" className="icon-btn" title={t("common:actions.delete")} onClick={onDelete}>
          <Trash2 />
        </button>
      </div>
      {failed && last?.note && <p className="pj-auto-note">{last.note}</p>}
      {open && last && (
        <StepsOutput title={t("automations.output")} output={here?.output || ""} live={running || !here} />
      )}
    </div>
  );
}
