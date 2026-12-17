// One tab of a project's page, put into its own element (useHosts.ts), which its tile takes in: the chat, with the line
// of its separate copy (Apart.tsx) and its loop above it; on the Overview's new chat, the Overview around its box.
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import type { CodeAllow } from "../../../shared/code";
import type { ChatRun } from "../../../shared/projects";
import { ChatView } from "../../ChatView";
import type { Props as ChatViewProps } from "../../ChatView/types";
import { LoopPanel } from "../../loop/LoopPanel";
import { Apart } from "./Apart";
import type { PChat, Props as PageProps } from "./types";

type Told = Pick<NonNullable<ChatViewProps["project"]>, "onActivity" | "onOpen">;

export function ChatHost({
  el,
  chatKey,
  chat: c,
  made,
  isHome,
  page,
  hidden,
  model,
  onModel,
  run,
  told,
  allow,
  create,
  started,
  othersBusy,
  busy,
  head,
  home,
  refresh,
}: {
  /** The tab's own element. */
  el: HTMLDivElement;
  /** The tab's key: its chat's id, or a new chat's own ("new-3"). */
  chatKey: string;
  /** Its chat, once there is one. */
  chat?: PChat;
  /** Whether the tab's new chat was made meanwhile (its key stays the new chat's). */
  made: boolean;
  /** The Overview's new chat: the Overview stands around its message box. */
  isHome: boolean;
  /** What the page is given: the project, the theme, the models and apps, and what opens elsewhere. */
  page: PageProps;
  hidden: boolean;
  model: string;
  onModel: (m: string) => void;
  run?: ChatRun;
  told: Told;
  allow?: CodeAllow;
  create: (place: "folder" | "worktree", m: string, allow?: CodeAllow) => Promise<string>;
  started: (chatId: string) => void;
  othersBusy: boolean;
  /** Whether the chat works now. */
  busy: boolean;
  head: ReactNode;
  home: ReactNode;
  refresh: () => void;
}) {
  const { project, theme, models, apps, onOpenApp, onOpenSettings, onAppChanged } = page;
  const own = !!c && c.place.kind === "worktree" && !c.place.ended,
    draft = !c && !made;
  const col: ReactNode = (
    <>
      {c && c.place.kind === "worktree" && <Apart project={project.id} chat={c} busy={busy} onChanged={refresh} />}
      {c && <LoopPanel chatId={c.id} copy={c.place.kind !== "worktree" ? undefined : c.place.ended || "open"} />}
      <ChatView
        hidden={hidden}
        chatId={c && !made ? chatKey : null}
        theme={theme}
        models={models}
        model={model}
        onModel={onModel}
        apps={apps}
        run={run}
        project={{
          id: project.id,
          name: project.name,
          folder: own ? c!.place.path : project.folder,
          ...told,
          allow,
          ...(draft ? { create, started, apart: othersBusy } : {}),
          ...(isHome ? { under: head, below: home } : {}),
        }}
        onChat={() => {}}
        onChanged={refresh}
        onOpenApp={onOpenApp}
        onOpenSettings={onOpenSettings}
        onAppChanged={onAppChanged}
      />
    </>
  );
  return createPortal(col, el);
}
