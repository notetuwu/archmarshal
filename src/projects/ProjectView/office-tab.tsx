// The project's office, a tab of the code view's side bar (Office/): who finished unseen is told as the Overview tells
// it; the tab's count is who needs the person.
import type { ChatRun, Project, ProjectSummary } from "../../../shared/projects";
import type { ModelList } from "../../../shared/types";
import { Office } from "../Office";
import { deleteChat } from "../Overview";
import type { PChat } from "./types";

export function officeTab({
  project,
  runs,
  seenAt,
  leftAt,
  sight,
  hidden,
  models,
  officeModel,
  office,
  change,
  openChat,
  refresh,
  onChatsChanged,
}: {
  project: ProjectSummary;
  runs: Record<string, ChatRun>;
  seenAt: Record<string, number>;
  leftAt?: number;
  sight: string[];
  hidden: boolean;
  models: ModelList;
  /** The model a desk's new chat starts with. */
  officeModel: string;
  office?: Project["office"];
  change: (what: { office: Project["office"] }) => Promise<boolean>;
  openChat: (chat: string) => void;
  refresh: () => void;
  onChatsChanged?: () => void;
}) {
  const isNew = (c: PChat) => {
    const r = runs[c.id],
      seen = seenAt[c.id] ?? leftAt;
    return !!r && r.state === "idle" && !!seen && r.since > seen && !sight.includes(c.id);
  };
  return {
    badge: project.chats.filter((c) => runs[c.id]?.state === "waiting" || runs[c.id]?.state === "error").length,
    view: (shown: boolean) => (
      <Office
        project={project}
        runs={runs}
        office={office}
        isNew={isNew}
        seenAt={{ ...seenAt, ...Object.fromEntries(sight.map((id) => [id, Date.now()])) }}
        model={officeModel}
        modelName={models.models.find((m) => m.id === officeModel)?.name || officeModel}
        onSave={(o) => change({ office: o })}
        onOpen={openChat}
        onFire={async (chat) => {
          await deleteChat(chat);
          refresh();
          onChatsChanged?.();
        }}
        shown={shown && !hidden}
      />
    ),
  };
}
