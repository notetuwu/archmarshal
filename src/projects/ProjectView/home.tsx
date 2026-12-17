// The Overview of a project's page, as two parts its tab's chat takes in: its head (above the message box: the
// project's name, folders, what's kept from the model) and the rest (under it: where you left off, all the chats).
import type { ComponentProps } from "react";
import { api } from "../../api";
import { deleteChat, Overview, OverviewHead, type HomeProps } from "../Overview";

type HeadOnly = Omit<ComponentProps<typeof OverviewHead>, keyof HomeProps>;

/** `base`: what both parts are told; `refresh` and `onChatsChanged`: what's told once a chat or the project changed. */
export function homeOf(
  base: Omit<HomeProps, "onRename" | "onDelete" | "onRenameProject">,
  headOnly: HeadOnly,
  refresh: () => void,
  onChatsChanged?: () => void,
) {
  const homeProps: HomeProps = {
    ...base,
    onRename: (chat: string, title: string) => {
      api(`/api/chats/${chat}`, { method: "PATCH", body: JSON.stringify({ title }) }).then(refresh, () => {});
    },
    onDelete: async (chat: string) => {
      await deleteChat(chat);
      refresh();
      onChatsChanged?.();
    },
    onRenameProject: (name: string) => {
      api(`/api/projects/${base.project.id}`, { method: "PATCH", body: JSON.stringify({ name }) }).then(
        refresh,
        () => {},
      );
    },
  };
  const head = <OverviewHead {...homeProps} {...headOnly} />;
  const home = <Overview {...homeProps} />;
  return { head, home };
}
