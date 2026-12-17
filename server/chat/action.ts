// A button on a card that calls an app's tool directly, and what any tool is told besides its arguments.
import type { ActionRef, ActionResult, Chat, Part, Provider } from "../../shared/types";
import { findModel } from "../ai";
import type { LiveApp, RunContext } from "../apps/app";
import { liveApps } from "../apps/registry";
import { readChat, writeChat } from "../store";
import type { Screen } from "./screen";

/** What a tool is told besides its arguments: the chat, what the person picked to talk about (when it's this app's),
 *  and the model that's answering. */
export function contextFor(
  chat: Chat,
  app: LiveApp | undefined,
  found: { provider: Provider; model: string } | null,
  screen?: Screen,
): Omit<RunContext, "signal" | "status"> {
  const view = app && screen?.views[app.id];
  return {
    chat: chat.id,
    ...(view ? { view } : {}),
    ...(chat.focus && app && chat.focus.app === app.id ? { focus: chat.focus.value } : {}),
    ...(found
      ? {
          model: {
            kind:
              found.provider.kind === "ollama"
                ? "ollama"
                : found.provider.kind === "claude"
                  ? "claude-code"
                  : found.provider.cloud || "openai-compatible",
            baseUrl: found.provider.baseUrl,
            name: found.model,
            local: found.provider.local,
          },
        }
      : {}),
  };
}

/** A button on a card that calls one of the app's tools directly (Apply, Accept): the action is looked up in the saved
 *  card, so only what the app put there can run. The tool's card replaces the one the button was on, and the model is
 *  told what the person did, for the rest of the conversation. */
export async function runAction(ref: ActionRef, model: string, screen?: Screen): Promise<ActionResult> {
  const chat = readChat(ref.chatId);
  let part: Extract<Part, { type: "tool" }> | undefined;
  for (const m of chat?.messages || [])
    for (const p of m.parts || []) if (p.type === "tool" && p.id === ref.partId) part = p;
  const action = (ref.row == null ? part?.card?.actions : part?.card?.rows?.[ref.row]?.actions)?.[ref.index];
  if (!chat || !part || !action || action.do !== "call") throw new Error("That button isn't in this chat any more.");
  const app = (await liveApps()).find((a) => a.id === part!.app),
    tool = app?.tools.find((t) => t.name === `${app.id}_${action.tool}`);
  if (!app?.running || !tool) throw new Error(`${app?.name || "The app"} isn't running, or no longer offers that.`);
  const out = await tool.run(action.args || {}, {
    ...contextFor(chat, app, findModel(model), screen),
    byPerson: true,
    signal: AbortSignal.timeout(180_000),
    status: () => {},
  });
  if (out.card) part.card = out.card;
  chat.history.push({
    role: "user",
    content: `(I pressed "${action.label}" on the card "${part.card?.title || part.label}". ${app.name} answered: ${out.text.slice(0, 1500)})`,
  });
  chat.history.push({ role: "assistant", content: "Noted." });
  chat.updatedAt = Date.now();
  writeChat(chat);
  return {
    app: app.id,
    ...(out.card ? { card: out.card } : {}),
    ...(out.open !== undefined ? { open: out.open } : {}),
  };
}
