// What a step of code mode knows about the chat it is in: which chat (to answer when it asks), and how a file is
// opened beside the chat.
import { createContext } from "react";
import type { CodeAllow } from "../../shared/code";

export interface StepsHostValue {
  chatId: string | null;
  /** The folder the chat works in (for a small picture of an image file a step wrote). */
  folder?: string | null;
  /** Opens a file of the working folder in the editor (`diff`: showing what changed). Absent while Code is off. */
  open?: (file: string, line?: number, diff?: boolean, root?: string) => void;
  /** What's written in the message box right now, taken out of it (it goes along with a Deny or "Keep planning"). */
  take?: () => string;
  /** The pictures this chat's browser took, in the order they were taken: a click on one of them opens them all. */
  shots?: { name: string; of?: string }[];
  /** A plan was approved to be carried out in this mode: the mode button follows. */
  onMode?: (mode: CodeAllow) => void;
}
export const StepsHost = createContext<StepsHostValue>({ chatId: null });
