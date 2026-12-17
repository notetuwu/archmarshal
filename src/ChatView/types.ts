// The shapes the chat's parts share: what the chat view is given, a message as shown, what's attached, an edit.
import type { ReactNode } from "react";
import type { AppInfo, ChatMessage, Focus, ModelList, Picture } from "../../shared/types";
import type { Theme } from "../../shared/theme";
import type { ChatRun } from "../../shared/projects";
import type { CodeAllow } from "../../shared/code";
import type { ArtifactHost } from "../artifacts";
import type { CardHost } from "../cards";
import type { CodeSpaceProps } from "../code/CodeSpace";
import type { Ring } from "../phone/Meter";
import type { SettingsAt } from "../Settings";

export interface Props {
  hidden: boolean;
  chatId: string | null;
  theme: Theme;
  models: ModelList;
  model: string;
  apps: AppInfo[];
  onModel: (id: string) => void;
  onChat: (id: string) => void;
  onChanged: () => void;
  onOpenApp: (id: string, target?: unknown) => void;
  onOpenSettings: (at?: SettingsAt) => void;
  onAppChanged: (id: string) => void;
  /** Something picked elsewhere in the portal to talk about (an email in Mail): pinned above the message box. */
  ask?: { focus: Focus; n: number } | null;
  /** As a panel beside something else (the conversation open in Mail): a new chat that starts out about `focus`, with
   *  a few things to ask in place of the welcome. It stays the same chat as `focus` changes (another email opened):
   *  only what it's about moves along. `say`: a message to send now (Mail's search bar asks the chat to find mail);
   *  it goes with the tools on, as finding needs them. */
  side?: { focus: Focus | null; hints: string[]; say?: { text: string; n: number } };
  /** As one of a project's chats (projects/ProjectView.tsx): it works in `folder` for good, and the folder's place
   *  (the files, the editor) is the project's, told what this chat does to a file and which file it wants shown. */
  project?: {
    id: string;
    name: string;
    folder: string;
    onActivity: (a: CodeSpaceProps["activity"]) => void;
    onOpen: (o: NonNullable<CodeSpaceProps["open"]>) => void;
    /** A new chat that isn't made yet (it is with its first message): makes it, in the project's folder or in a
     *  separate copy of it, and says which chat it is. `apart`: start out in a separate copy (another chat of the
     *  project is working). */
    create?: (place: "folder" | "worktree", model: string, allow?: CodeAllow) => Promise<string>;
    apart?: boolean;
    /** The new chat was made elsewhere (Keep going makes its own, in a separate copy): which chat it is. */
    started?: (chatId: string) => void;
    /** The mode a new chat starts in (the project's). */
    allow?: CodeAllow;
    /** What the box starts out with (an example that was clicked). */
    text?: string;
    /** The project's home: what's shown under the message box (the project's chats), and under the project's name
     *  (its folders, what's kept from the model). */
    below?: ReactNode;
    under?: ReactNode;
  };
  /** What the server says this chat is doing: a turn that runs there without this page having started it (the page
   *  was loaded again, another chat sent it a message) is joined and followed. */
  run?: ChatRun;
  /** This chat became a project's first chat ("Make it a project"). */
  onProject?: (projectId: string) => void;
  /** Whether this chat could become a project (it works in a folder and isn't in one): its id, or null. */
  onCanBeProject?: (chatId: string | null) => void;
  /** How full the context is, and summarizing it: for the phone's top bar (phone/Meter.tsx), which shows it there. */
  onRing?: (r: Ring | null) => void;
}
export type Shown = ChatMessage & {
  error?: string;
  live?: boolean;
  /** What the model's server says it's at before it writes ("Reading the conversation (40%)"). */ says?: string;
};
/** Something attached to the message being written: a picture (made small enough to send), or a text file's contents
 *  (`pasted`: a long text that was pasted into the box, kept out of it as a file). */
export type Does = "chat" | "agent" | "code" | "research";
export type Attached = { name: string } & ({ picture: Picture } | { text: string; pasted?: boolean });
/** Changing a message of theirs in place (Edit): whether it's being changed, whether the chat works in a folder, and
 *  what Edit, Escape and Send do. */
export type Editing = {
  on: boolean;
  coding: boolean;
  start: () => void;
  cancel: () => void;
  send: (said: string) => void;
};
export type Host = Omit<CardHost, "partId" | "app"> | null;
/** What the chat knows about its artifacts; each text part adds its own text to it (see ArtifactHost). */
export type Arts = Omit<ArtifactHost, "part" | "source" | "live"> | null;
