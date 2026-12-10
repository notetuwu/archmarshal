// What a step of code mode knows about the chat it is in: which chat (to answer when it asks), and how a file is
// opened beside the chat.
import { createContext } from "react";

export interface StepsHostValue {
  chatId: string | null;
  /** Opens a file of the working folder in the editor (`diff`: showing what changed). Absent while Code is off. */
  open?: (file: string, line?: number, diff?: boolean) => void;
}
export const StepsHost = createContext<StepsHostValue>({ chatId: null });
