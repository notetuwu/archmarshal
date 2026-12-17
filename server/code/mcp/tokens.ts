// The tokens of the chats' runs: one is made for each run, and the MCP config the harness is started with points at
// /mcp/<token>, so a call says by its address which chat makes it.
import crypto from "node:crypto";
import { ports } from "../../share";
import { readChat } from "../../store";
import type { Picture, Research, Token } from "./common";

export const tokens = new Map<string, Token>();

/** A token for one run of a chat: the MCP config the harness is started with points at /mcp/<token>. Null: there is
 *  no such chat (or the server doesn't know its own port yet). */
/** `apart`: for a model whose server doesn't pass on a picture that stands in a tool's answer (Strata drops it
 *  there, though its model reads pictures in a message): the browser's pictures are handed to this instead, just
 *  before the tool answers, so the harness can give each to the model as a message that arrives with the answer. */
export function mcpFor(
  chatId: string,
  research?: Research,
  apart?: (p: Picture) => void,
): { url: string; done: () => void } | null {
  const chat = readChat(chatId);
  if (!chat || !ports.api) return null;
  const token = crypto.randomBytes(24).toString("hex");
  const t: Token = {
    chatId,
    stop: new AbortController(),
    ...(apart ? { apart } : {}),
    ...(research ? { research } : {}),
  };
  tokens.set(token, t);
  return {
    url: `http://127.0.0.1:${ports.api}/mcp/${token}`,
    done: () => {
      tokens.delete(token);
      t.stop.abort();
    },
  };
}
