// One tool call: Archmarshal's own tools, deep research, the browser's and the loop's, and the models list.
import { listModels } from "../../ai";
import { readChat } from "../../store";
import { isOwnMcp, ownMcpCall, OwnRefused } from "../../own/tools";
import { unaskedChatTools } from "../../own/chats";
import { askStep } from "../harness";
import { Refused, type Content, type Token } from "./common";
import { ownCall } from "./own-calls";

export async function call(t: Token, name: string, a: any, useId = ""): Promise<string | Content[]> {
  // Archmarshal's own tools: what changes something asks the person in this call's step (harness.askStep); in Keep
  // going nobody is asked, and only what needs no asking is done.
  const loop = !!readChat(t.chatId)?.loop;
  if (isOwnMcp(name) && (!loop || unaskedChatTools.includes(name))) {
    try {
      return await ownMcpCall(
        t.chatId,
        name,
        a && typeof a === "object" ? a : {},
        loop ? undefined : (question) => askStep(t.chatId, name, useId, question),
        t.stop.signal,
      );
    } catch (e) {
      throw new Refused(e instanceof OwnRefused ? e.message : `That didn't work: ${(e as Error).message}`);
    }
  }
  if (name === "deep_research" && t.research) {
    const question = String(a?.question || "").trim(),
      research = t.research;
    if (!question) throw new Refused("Say what to research (question).");
    t.research = undefined;
    try {
      return await research(
        question.slice(0, 6000),
        String(a?.context || "")
          .trim()
          .slice(0, 6000),
      );
    } catch (e) {
      throw new Refused(
        `The research came to nothing: ${(e as Error).message} Don't try it again: tell the user, and answer what you can from the project, saying what is from memory.`,
      );
    }
  }
  const own = await ownCall(t, name, a);
  if (own !== null) return own;
  if (!readChat(t.chatId)?.project) throw new Refused("This chat isn't part of a project (any more).");
  if (name === "models_list") {
    const list = (await listModels()).models;
    // (Only the ones a chat of a project can work with: the others would only be noise to read.)
    const can = list.filter((m) => m.code);
    return `${can.map((m) => `- ${m.id}: ${m.name} (${m.provider}${m.local ? ", on this computer" : m.place === "network" ? ", on another computer of the user's" : ""})`).join("\n") || "No model here can work in a folder."}${list.length > can.length ? `\n(${list.length - can.length} more models are set up that can't work in a folder: not for chat_start.)` : ""}`;
  }
  throw new Refused(`There is no tool ${name}.`);
}
