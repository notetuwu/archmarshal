// The dialogs of a project's page: the folder picker for another folder, the tests' settings, the automations and which files are kept
// from the model; each saves through the project (useDetail.ts) and stays open with why, when that fails.
import { FolderPicker } from "../../code/FolderPicker";
import type { ProjectSummary } from "../../../shared/projects";
import { AutomationsDialog } from "../automations";
import { TestsDialog } from "../tests";
import { Kept } from "./Kept";
import type { useDetail } from "./useDetail";

export function Dialogs({
  detail,
  project,
  automations,
  testing,
  setTesting,
  keeping,
  setKeeping,
}: {
  detail: ReturnType<typeof useDetail>;
  project: ProjectSummary;
  automations: { open: boolean; setOpen: (on: boolean) => void };
  testing: boolean;
  setTesting: (on: boolean) => void;
  keeping: boolean;
  setKeeping: (on: boolean) => void;
}) {
  const { picking, setPicking, change, folders, note } = detail;
  return (
    <>
      {picking && (
        <FolderPicker
          recent={picking}
          onPick={(path) => {
            setPicking(null);
            change({ folders: [...folders, { path }] });
          }}
          onClose={() => setPicking(null)}
        />
      )}
      {testing && (
        <TestsDialog
          tests={detail.detail?.tests}
          error={note}
          onSave={async (t) => {
            if (await change({ tests: t })) setTesting(false);
          }}
          onClose={() => setTesting(false)}
        />
      )}
      {automations.open && (
        <AutomationsDialog project={project.id} folder={project.folder} onClose={() => automations.setOpen(false)} />
      )}
      {keeping && (
        <Kept
          hide={detail.detail?.hide}
          onSave={async (list) => {
            if (await change({ hide: list })) setKeeping(false);
          }}
          error={note}
          onClose={() => setKeeping(false)}
        />
      )}
    </>
  );
}
