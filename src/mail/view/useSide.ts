// The chat beside Mail, as a panel: one conversation that follows what's open, kept while the panel is closed.
import { useState } from "react";
import type { Focus } from "../../../shared/types";
import { focusOf } from "../format";
import type { Full } from "../types";

export interface Side {
  key: number;
  focus: Focus | null;
  shown: boolean;
  say?: { text: string; n: number };
}

export function useSide(thread: Full | null) {
  /** The chat beside Mail: one conversation that follows what's open (`focus`), kept while the panel is closed
   *  (`shown`), so opening it again goes on where it was. `say`: what the search bar asked it to find. */
  const [side, setSide] = useState<Side | null>(null);
  const chatting = !!side?.shown;
  /** Opens the chat beside Mail (the same conversation as before, if there was one), and has it find what's described. */
  const askChat = (text?: string) =>
    setSide((was) => ({
      key: was?.key || 1,
      focus: was?.focus ?? focusOf(thread),
      shown: true,
      ...(text ? { say: { text, n: (was?.say?.n || 0) + 1 } } : was?.say ? { say: was.say } : {}),
    }));
  return { side, setSide, chatting, askChat };
}
