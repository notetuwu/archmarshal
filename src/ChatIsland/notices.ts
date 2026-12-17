// The island's notices: what a chat other than the one in view did (finished, waits for the person, failed), in
// words that follow the language, and whether a chat is on screen.
import i18n from "i18next";
import { Check, CircleHelp, Map as MapIcon, ShieldQuestion, TriangleAlert } from "lucide-react";

/** done: finished its answer; ok, question, plan: waits for the person; failed: ended with an error. */
export type Kind = "done" | "ok" | "question" | "plan" | "failed";
export interface Notice {
  chatId: string;
  kind: Kind;
  at: number;
  /** The command or file it wants to touch, or why it failed. */ detail: string;
}

/** How long "finished" stays (the pointer on the island holds it). */
export const FINISHED_MS = 7000;
export const ICON = { done: Check, ok: ShieldQuestion, question: CircleHelp, plan: MapIcon, failed: TriangleAlert };
export const TONE = { done: "done", failed: "error", ok: "ask", question: "ask", plan: "ask" };

/** A waiting chat's notice, from what the server says it waits for (server/runs/). */
export function waiting(chatId: string, doing: string): Notice {
  const at = Date.now();
  if (/your answer/i.test(doing)) return { chatId, kind: "question", at, detail: "" };
  if (/look at its plan/i.test(doing)) return { chatId, kind: "plan", at, detail: "" };
  return {
    chatId,
    kind: "ok",
    at,
    detail: doing.replace(/^(waiting for your ok|keep going waits for your ok)\s*:?\s*/i, "").trim(),
  };
}

/** What happened, in a few words ("wants to run a command"), the same as a line of its own ("Wants to run a
 *  command"), and the rest ("npm test"). Made where it's shown, so it follows the language. */
export function wordsOf(n: Notice): { words: string; line: string; more: string } {
  const t = (key: string) => i18n.t(key, { ns: "common" });
  switch (n.kind) {
    case "done":
      return { words: t("island.state.done"), line: t("island.line.done"), more: "" };
    case "failed":
      return { words: t("island.state.failed"), line: t("island.line.failed"), more: n.detail };
    case "question":
      return { words: t("island.state.question"), line: t("island.line.question"), more: "" };
    case "plan":
      return { words: t("island.state.plan"), line: t("island.line.plan"), more: "" };
    case "ok": {
      const run = /^Run\s+/.exec(n.detail),
        file = /^(Edit|Write)\s+/.exec(n.detail);
      if (run) return { words: t("island.state.run"), line: t("island.line.run"), more: n.detail.slice(run[0].length) };
      if (file)
        return { words: t("island.state.file"), line: t("island.line.file"), more: n.detail.slice(file[0].length) };
      return { words: t("island.state.ok"), line: t("island.line.ok"), more: n.detail };
    }
  }
}
export const sentence = (n: Notice) => {
  const { line, more } = wordsOf(n);
  return more ? `${line}: ${more}` : line;
};

/** Whether the chat's conversation is on screen (its page, a tile in front, the panel beside Mail). */
export const onScreen = (chatId: string) =>
  [...document.querySelectorAll(`[data-chat="${CSS.escape(chatId)}"]`)].some((el) => el.getClientRects().length > 0);
/** The conversation's chat is on screen: its chat, or a new chat in front that has no id yet (the conversation's, as
 *  only the chat in front can have been put into conversation mode before its first message). */
export const talkOnScreen = (chatId: string | null) =>
  chatId
    ? onScreen(chatId)
    : [...document.querySelectorAll(".chat:not(.side):not([data-chat])")].some((el) => el.getClientRects().length > 0);
/** Another window or tab is in front of this one. */
export const away = () => document.hidden || !document.hasFocus();
