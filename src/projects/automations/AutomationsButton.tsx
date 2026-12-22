// The automations' button in the project's head, once the project has one: it turns while one runs, and is in the
// warning colour when one's last run failed. It opens the dialog.
import { useTranslation } from "react-i18next";
import { LoaderCircle, Workflow } from "lucide-react";
import { useAutomationsState } from "./store";
import { bad } from "./words";
import "../automations.css";

export function AutomationsButton({ project, onOpen }: { project: string; onOpen: () => void }) {
  const { t } = useTranslation("projects");
  const s = useAutomationsState(project);
  if (!s?.list.length) return null;
  const running = s.last.some((r) => r.state === "running"),
    failed = s.list.find((a) => bad(s.last.find((r) => r.automation === a.id)));
  const says = running
    ? t("automations.button.running")
    : failed
      ? t("automations.button.failed", { name: failed.name })
      : t("automations.title");
  return (
    <button
      type="button"
      className={`icon-btn pj-auto-btn${failed && !running ? " warn" : ""}`}
      title={says}
      onClick={onOpen}
    >
      {running ? <LoaderCircle className="spin" /> : <Workflow />}
    </button>
  );
}
