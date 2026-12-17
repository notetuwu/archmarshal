// The rounds of a plain chat's turn (and of a conversation): the model answers, its tool calls run, and the results
// go back to it, until it answers without a call or the rounds run out.
import type { ModelMessage, Picture } from "../../shared/types";
import { NoToolsError, type ToolDef } from "../ai";
import { SCREEN_NOTE } from "../own/screen";
import { askRound } from "./ask";
import { historyFor, LAST_ROUND_NOTE, MAX_ROUNDS, MOST_SCREENS, systemFor } from "./prompt";
import { runToolCall } from "./tool-call";
import type { Turn } from "./types";

/** What a model was last asked in a plain chat, for the one small question that follows it (suggest.ts): asked as a
 *  continuation, a model on this computer, which remembers one conversation only, doesn't lose this one. */
export let lastAsked: { chatId: string; model: string; messages: ModelMessage[]; tools: ToolDef[] } | null = null;

export async function runRounds(t: Turn) {
  const { chat, apps, talk, usable, kept, req, signal, grow, send, save, takeQueued } = t;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const picked = chat.focus && apps.find((a) => a.id === chat.focus!.app);
    const about = picked
      ? `\n\nThe user picked "${chat.focus!.label}" in ${picked.name} to talk about: questions are about that unless they name something else. Use ${picked.name}'s tools to read it rather than guessing; they know which one is meant.`
      : "";
    // (The last round: no tools, so what it writes is the answer, not one more step that nothing follows.)
    const last = round === MAX_ROUNDS - 1 && t.tools.length > 0;
    if (last) t.tools = [];
    const system = systemFor(chat, talk, { apps, usable, kept }, about) + (last ? LAST_ROUND_NOTE : "");
    const messages: ModelMessage[] = [{ role: "system", content: system }, ...historyFor(chat)];
    const ask = (defs: ToolDef[]) => askRound(t, messages, defs);
    let answer;
    try {
      answer = await ask(t.tools);
    } catch (e) {
      // (The picture of the screen was too much for the model: taken out again, or every later message would fail
      // too, and the model says so.)
      const seen = chat.history.at(-1);
      if (!signal.aborted && seen?.images && seen.content === SCREEN_NOTE) {
        // (Earlier ones too, seen by another model before.)
        for (const m of chat.history) if (m.images && m.content === SCREEN_NOTE) delete m.images;
        seen.content = `(The picture of the screen couldn't be read by this model: ${(e as Error).message.slice(0, 200)}. Tell the user it can't look at pictures here and that another model can; don't guess what's on the screen.)`;
        save();
        continue;
      }
      if (!(e instanceof NoToolsError) || !t.tools.length) throw e;
      // A model that can't call tools still answers, just without the apps.
      send({
        type: "notice",
        text: "This model can't use tools, so it answers without your apps. Pick another model for app questions.",
      });
      t.tools = [];
      answer = await ask([]);
    }
    // (Calls in the last round, which had no tools, go unheard: the turn ends on what it wrote, or says it stopped.)
    if (last && answer.toolCalls.length) {
      answer = { text: answer.text, toolCalls: [] };
      if (!answer.text.trim()) {
        const said =
          "I've used all the steps one answer allows and stopped here. Say \"go on\" and I'll carry on where I left off.";
        grow("text", said);
        answer.text = said;
      }
    }
    chat.history.push({
      role: "assistant",
      content: answer.text,
      ...(answer.toolCalls.length ? { toolCalls: answer.toolCalls } : {}),
    });
    // Through, unless the person wrote meanwhile (runs.ts keeps what they send while it works): the answer goes on
    // with that, in the same turn.
    if (!answer.toolCalls.length)
      lastAsked = talk
        ? null
        : {
            chatId: chat.id,
            model: req.model,
            messages: [...messages, { role: "assistant", content: answer.text }],
            tools: t.tools.map(({ name, description, parameters }) => ({ name, description, parameters })),
          };
    if (!answer.toolCalls.length) {
      if (takeQueued()) {
        round = -1;
        continue;
      }
      break;
    }

    let pictures: Picture[] | undefined;
    for (const call of answer.toolCalls) {
      const got = await runToolCall(t, call);
      if (got) pictures = got;
    }
    // (Between two rounds of tools: what the person wrote meanwhile is read with the results.)
    takeQueued();
    // A picture of the screen goes last, as a message of its own (a tool's answer is only text). Old ones
    // say nothing any more, but taking one out makes a model on this computer read everything since again: they go
    // together, once there are a few.
    if (pictures) {
      if (chat.history.filter((m) => m.images && m.content === SCREEN_NOTE).length >= MOST_SCREENS)
        for (const m of chat.history)
          if (m.images && m.content === SCREEN_NOTE) {
            delete m.images;
            m.content = "(An earlier picture of the user's screen stood here.)";
          }
      chat.history.push({ role: "user", content: SCREEN_NOTE, images: pictures });
      save();
    }
  }
}
