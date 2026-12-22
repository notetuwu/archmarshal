// What the tiles of a project's chats are given by the page that uses them (ProjectView), and the kind of data a
// dragged tab carries.
import type { ReactNode } from "react";
import type { ChatEntry } from "../ChatMenu";
import type { Space, Target } from "../../code/space";

export interface TilesCtx {
  space: Space;
  /** A tab's name, what stands before it (what the chat is doing; the home's icon), and whether it can be closed
   *  and moved (the project's home can't). */
  title: (key: string) => string;
  mark: (key: string) => ReactNode;
  fixed: (key: string) => boolean;
  /** Gives a tab's chat a new title; undefined for a tab whose chat can't be renamed (the Overview, a chat not made yet). */
  rename?: (key: string) => ((title: string) => void) | undefined;
  /** Deletes a tab's chat, once the person said yes. */ remove: (key: string) => void;
  /** The element that holds what a tab shows. */
  host: (key: string) => HTMLElement;
  activate: (key: string) => void;
  close: (key: string) => void;
  focusGroup: (id: string) => void;
  move: (key: string, to: Target) => void;
  resize: (split: string, i: number, at: number) => void;
  evenOut: (split: string, i: number) => void;
  /** "+" in a tile's strip: a new chat there. */
  add: (group: string) => void;
  /** A tab as the list of a tile's tabs shows it (when its strip can't show them all), and going to one: its tab in
   *  front, its tile focused, the keyboard in its message box. */
  entry: (key: string) => ChatEntry;
  go: (key: string) => void;
}
export const DRAG = "application/x-project-chat";
