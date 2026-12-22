// What a project's page gives the code view when the project's own side bar is on (CodeSpaceProps.inside): the bar's
// top and foot, the chats' tab, and the page's head, which then stands over the chat (or the code, when only that shows).
import type { ReactNode } from "react";
import type { ChatRun, ProjectSummary } from "../../../shared/projects";
import type { ProjectShows } from "../../../shared/theme";
import type { InsideSpace } from "../../code/CodeSpace/common";
import type { Inside } from "../inside";
import { helpersOf } from "../parts";
import { ChatsPane } from "./ChatsPane";
import type { PChat } from "./types";

export function insideTab({
  frame,
  project,
  runs,
  seenAt,
  leftAt,
  sight,
  front,
  atHome,
  shows,
  setShows,
  head,
  goHome,
  add,
  openChat,
  rename,
  remove,
}: {
  frame: Inside;
  project: ProjectSummary;
  runs: Record<string, ChatRun>;
  seenAt: Record<string, number>;
  leftAt?: number;
  sight: string[];
  front: string;
  atHome: boolean;
  shows: ProjectShows;
  setShows: (s: ProjectShows) => void;
  head: ReactNode;
  goHome: () => void;
  add: () => void;
  openChat: (chat: string) => void;
  rename: (chat: string, title: string) => void;
  remove: (chat: string) => void;
}): InsideSpace {
  const { own, of } = helpersOf(project);
  const latest = (a: PChat, b: PChat) => b.updatedAt - a.updatedAt;
  const unread = (c: PChat) => {
    const r = runs[c.id],
      seen = seenAt[c.id] ?? leftAt;
    return !!r && r.state === "idle" && !!seen && r.since > seen && !sight.includes(c.id);
  };
  // (Going to a chat from the code alone brings the chat back beside it.)
  const show = (go: () => void) => () => {
    go();
    if (shows === "code") setShows("both");
  };
  return {
    id: project.id,
    name: project.name,
    look: { icon: project.icon, color: project.color },
    folder: project.folder,
    out: frame.out,
    goOut: frame.goOut,
    calling: frame.calling(project.id),
    termOpen: frame.termOpen,
    onTerm: frame.onTerm,
    onSettings: frame.onSettings,
    tabs: frame.layout.tabs,
    shows,
    setShows,
    head,
    waiting: project.chats.filter((c) => runs[c.id]?.state === "waiting" || runs[c.id]?.state === "error").length,
    chats: (
      <ChatsPane
        own={[...own].sort(latest)}
        started={[...of.values()].flat().sort(latest)}
        front={front}
        runs={runs}
        unread={unread}
        atHome={atHome}
        onHome={show(goHome)}
        onNew={show(add)}
        onOpen={(id) => show(() => openChat(id))()}
        onRename={rename}
        onDelete={remove}
      />
    ),
  };
}
