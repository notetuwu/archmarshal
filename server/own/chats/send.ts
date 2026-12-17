// Sending a chat a message (chat_send) and stopping one (chat_stop).
import { queueRun, startRun, stopRun } from "../../runs";
import { readChat } from "../../store";
import type { OwnResult, OwnTool, Proposal } from "../tools";
import { Refused } from "../where";
import { text, str, said, yes, MAX_SENDS, MAX_HOPS, stateOf, modelOf, quote } from "./helpers";
import { me, pickChat, turnFor, named } from "./pick";
import { turnOf, hopsOf, waitsFor, answerOf } from "./limits";

export const send: OwnTool = {
  name: "chat_send",
  label: ["Send a chat a message", "Sending a chat a message", "Sent a chat a message"],
  kinds: ["chat", "code", "talk"],
  risk: "changes Archmarshal",
  about: (a) => text(a.chat),
  description:
    "Sends another chat a message, marked as coming from this chat: it starts a turn there (one that's working gets it after its current turn; a chat this chat started itself reads it at its next step). A chat of this project (in a code chat) or one this chat started itself gets it without asking the user; any other only after the user said yes.",
  parameters: {
    type: "object",
    properties: {
      chat: str("The chat's id (from chats_list) or its title."),
      message: str("What to tell it. It doesn't see this conversation: say everything it needs."),
      wait: {
        type: "boolean",
        description:
          "true: this call returns only once that chat has finished, with its answer (this can take minutes). false (default): at once; chat_read shows its answer later.",
      },
    },
    required: ["chat", "message"],
  },
  run: async (a, ctx): Promise<OwnResult | Proposal> => {
    const self = me(ctx),
      message = said(a.message),
      wait = yes(a.wait);
    if (!self) throw new Refused("This chat isn't there any more.");
    const c = pickChat(self, a.chat);
    if (c.id === self.id) throw new Refused("That's this chat: a chat can't message itself.");
    if (!message) throw new Refused("The message is empty.");
    if (turnOf(ctx.chatId).sends >= MAX_SENDS)
      throw new Refused(
        `That's more than ${MAX_SENDS} messages in one turn: stop here and tell the user where things stand.`,
      );
    if (hopsOf(self) >= MAX_HOPS)
      throw new Refused(
        "The chats have been messaging each other for a while without the user: stop here and tell the user where things stand, so they can say how to go on.",
      );
    // (It waits for this one, directly or through others: waiting for it would never end.)
    if (wait)
      for (let x: string | undefined = c.id, n = 0; x && n < 20; x = waitsFor.get(x), n++)
        if (waitsFor.get(x) === self.id)
          throw new Refused(
            `"${c.title}" is itself waiting for this chat's answer: send without wait, or just answer.`,
          );
    const mine = c.startedBy === self.id,
      ours = ctx.kind === "code" && !!self.project && c.project === self.project;
    const busy = ["working", "waiting"].includes(stateOf(c.id).state);
    const go = async (): Promise<OwnResult> => {
      const t = turnOf(ctx.chatId);
      if (t.sends >= MAX_SENDS) throw new Refused(`That's more than ${MAX_SENDS} messages in one turn.`);
      t.sends++;
      const from = { chatId: self.id, title: readChat(self.id)?.title || self.title };
      // (Its own worker or task, at work: it reads it at its next step, as a conductor's word to its task always did.)
      if (mine && !wait && queueRun(c.id, `Message from ${from.title} (chat ${from.chatId}): ${message}`))
        return { text: `Told "${c.title}": it reads it at its next step.` };
      await startRun({ ...turnFor(c, modelOf(self)), text: message, from });
      if (!wait)
        return {
          text: `Sent to "${c.title}". It works on it by itself${busy ? " once its current turn is through" : ""}; chat_read shows its answer later.`,
        };
      return { text: `"${c.title}" answered:\n\n${await answerOf(self.id, c.id, ctx.signal)}` };
    };
    if (mine || ours) return go();
    return {
      ask: `Send ${named(c)} this message${busy ? " (it's working: it gets it after its current turn)" : ""}${c.code?.allow === "all" ? " (it works in Bypass: it does what it's asked without asking you)" : ""}: "${quote(message)}"?`,
      go,
    };
  },
};

export const stop: OwnTool = {
  name: "chat_stop",
  label: ["Stop a chat", "Stopping a chat", "Stopped a chat"],
  kinds: ["chat", "code", "talk"],
  risk: "changes Archmarshal",
  about: (a) => text(a.chat),
  description:
    "Stops a chat that is working (what the user had queued for it stays). One this chat started itself is stopped at once; any other only after the user said yes.",
  parameters: {
    type: "object",
    properties: { chat: str("The chat's id (from chats_list) or its title.") },
    required: ["chat"],
  },
  run: async (a, ctx): Promise<OwnResult | Proposal> => {
    const self = me(ctx),
      c = pickChat(self, a.chat),
      s = stateOf(c.id);
    if (c.id === ctx.chatId) throw new Refused("That's this chat: to stop, just end your turn.");
    if (s.state !== "working" && s.state !== "waiting")
      return { text: `"${c.title}" isn't working, so there's nothing to stop.` };
    const go = async (): Promise<OwnResult> => ({
      text: stopRun(c.id) ? `Stopped "${c.title}".` : `"${c.title}" wasn't working any more.`,
    });
    if (c.startedBy === ctx.chatId) return go();
    return {
      ask: `Stop ${named(c)}, which is ${s.state === "waiting" ? "waiting for you" : "working"} now${s.doing ? ` (${quote(s.doing, 80)})` : ""}?`,
      go,
    };
  },
};
