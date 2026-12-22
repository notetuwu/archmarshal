// The project's automations, a dialog: the list with how each one's last run went, or one being written. With none
// yet: what they're for, and a few to start from.
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Archive, ArrowLeft, Copy, FileCode, Plus, TriangleAlert, X } from "lucide-react";
import type { Automation, AutomationDraft } from "../../../shared/automations";
import { deleteAutomation, saveAutomation, useAutomationsState } from "./store";
import { AutomationForm } from "./AutomationForm";
import { AutomationRow } from "./AutomationRow";
import "../automations.css";

const EMPTY: AutomationDraft = {
  name: "",
  on: true,
  start: { kind: "command", command: "npm run build" },
  steps: [{ do: "copy", from: "", to: "" }],
};
/** What the empty dialog offers to start from. */
const READY: { key: string; icon: typeof Copy; draft: AutomationDraft }[] = [
  { key: "build", icon: Copy, draft: { ...EMPTY, steps: [{ do: "copy", from: "dist", to: "" }] } },
  {
    key: "backup",
    icon: Archive,
    draft: { ...EMPTY, start: { kind: "daily", at: "18:00" }, steps: [{ do: "zip", from: "*", to: "" }] },
  },
  {
    key: "script",
    icon: FileCode,
    draft: { ...EMPTY, start: { kind: "turn" }, steps: [{ do: "script", lang: "powershell", text: "" }] },
  },
];

export function AutomationsDialog({
  project,
  folder,
  onClose,
}: {
  project: string;
  folder: string;
  onClose: () => void;
}) {
  const { t } = useTranslation("projects");
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);
  const state = useAutomationsState(project);
  const [draft, setDraft] = useState<AutomationDraft | null>(null);
  const [gone, setGone] = useState<Automation | null>(null);
  const [error, setError] = useState("");
  const list = state?.list || [];
  /** Does something with the server, and says why when it doesn't work. */
  const tell = async (what: () => Promise<unknown>) => {
    setError("");
    try {
      await what();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  };
  const open = (d: AutomationDraft | null) => {
    setError("");
    setGone(null);
    setDraft(d);
  };
  return (
    <dialog
      ref={dialog}
      className="dialog wide pj-autos"
      onClose={onClose}
      // (Escape goes back from the form first; a click beside it doesn't throw away what's written.)
      onCancel={(e) => {
        if (!draft || e.target !== e.currentTarget) return;
        e.preventDefault();
        open(null);
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !draft) onClose();
      }}
    >
      <div className="dialog-in">
        <div className="dialog-head">
          {draft && (
            <button type="button" className="icon-btn" title={t("common:actions.back")} onClick={() => open(null)}>
              <ArrowLeft />
            </button>
          )}
          <h3>{!draft ? t("automations.title") : draft.id ? t("automations.change") : t("automations.new")}</h3>
          <button type="button" className="icon-btn" title={t("common:actions.close")} onClick={onClose}>
            <X />
          </button>
        </div>
        {draft ? (
          <AutomationForm
            first={draft}
            folder={folder}
            error={error}
            onSave={async (d) => {
              if (await tell(() => saveAutomation(project, d))) setDraft(null);
            }}
            onCancel={() => open(null)}
          />
        ) : (
          <>
            {state && !list.length && (
              <>
                <p className="muted pj-autos-say">{t("automations.empty")}</p>
                <div className="pj-autos-ready">
                  {READY.map((r) => (
                    <button key={r.key} type="button" onClick={() => open(structuredClone(r.draft))}>
                      <r.icon />
                      <span>
                        {t(`automations.ready.${r.key}`)}
                        <small>{t(`automations.ready.${r.key}Note`)}</small>
                      </span>
                    </button>
                  ))}
                </div>
              </>
            )}
            {!!list.length && (
              <div className="pj-autos-list">
                {list.map((a) => (
                  <AutomationRow
                    key={a.id}
                    project={project}
                    automation={a}
                    last={state?.last.find((r) => r.automation === a.id)}
                    tell={tell}
                    onEdit={() => open(structuredClone(a))}
                    onDelete={async () => {
                      if (await tell(() => deleteAutomation(project, a.id))) setGone(a);
                    }}
                  />
                ))}
              </div>
            )}
            {gone && (
              <p className="muted pj-autos-gone" role="status">
                {t("automations.deleted", { name: gone.name })}{" "}
                <button
                  type="button"
                  className="link-btn"
                  onClick={async () => {
                    if (await tell(() => saveAutomation(project, { ...gone, id: undefined }))) setGone(null);
                  }}
                >
                  {t("common:actions.undo")}
                </button>
              </p>
            )}
            {error && (
              <div className="msg-error">
                <TriangleAlert /> <span>{error}</span>
              </div>
            )}
            <div className="dialog-foot">
              <button type="button" className="btn" onClick={() => open(structuredClone(EMPTY))}>
                <Plus /> {t("automations.add")}
              </button>
              <span className="fill" />
              <span className="muted pj-autos-tip">{t("automations.ask")}</span>
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}
