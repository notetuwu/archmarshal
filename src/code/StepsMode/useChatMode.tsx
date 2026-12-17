// A plain chat's mode (Agent on, or a conversation), kept in the browser apart from code mode's.
import { useState } from "react";
import type { CodeAllow } from "../../../shared/code";
import { ModeMenu } from "./ModeMenu";

const CHAT_ALLOW = "portal-chat-allow",
  ORDER_CHAT: CodeAllow[] = ["ask", "edits", "all"];
/** A plain chat's mode (Agent on, or a conversation): what it may do in the terminals without asking. Kept in the
 *  browser, apart from code mode's. `now` reads it when a message is sent. */
export function useChatMode() {
  const [allow, set] = useState<CodeAllow>(() => {
    const a = localStorage.getItem(CHAT_ALLOW) as CodeAllow;
    return ORDER_CHAT.includes(a) ? a : "ask";
  });
  return {
    allow,
    button: (
      <ModeMenu
        small
        allow={allow}
        order={ORDER_CHAT}
        onAllow={(a) => {
          set(a);
          localStorage.setItem(CHAT_ALLOW, a);
        }}
      />
    ),
  };
}
