// The model this chat answers with (model_switch), told to the page through the turn.
import { reach } from "../reach";
import type { OwnResult, OwnTool, Proposal } from "../tools";
import { Refused } from "../where";
import { text, str } from "./helpers";
import { chatModel, pickModel } from "./pick";

export const switchChat: OwnTool = {
  name: "model_switch",
  label: ["Switch this chat's model", "Switching this chat's model", "Switched this chat's model"],
  kinds: ["chat", "code", "talk"],
  risk: "changes Archmarshal",
  about: (a) => text(a.model),
  description:
    "Switches the model THIS chat answers with (as the model menu under the message box does), from the user's next message on; this answer still comes from the current one. The user is asked first. For the model a new chat starts with, use model_default.",
  parameters: {
    type: "object",
    properties: { model: str('The model: its name or id, or words of its name ("haiku", "qwen 8b").') },
    required: ["model"],
  },
  run: async (a, ctx): Promise<OwnResult | Proposal> => {
    const was = chatModel(ctx.chatId),
      m = await pickModel(a.model, was);
    if (m.id === was) return { text: `This chat answers with ${m.name} already.` };
    const models = (await reach.models()).models,
      before = models.find((x) => x.id === was);
    const note = m.starts
      ? ` Strata isn't running it: the next message starts it in place of the model Strata runs now.`
      : m.place === "online" && (!before || before.place !== "online" || before.providerId !== m.providerId)
        ? ` The conversation then goes to ${m.provider}.`
        : "";
    return {
      ask: `Switch this chat from ${before ? `${before.name} (${before.provider})` : was || "its model"} to ${m.name} (${m.provider})? It answers with it from your next message on.${note}`,
      go: async () => {
        if (!reach.tellPage(ctx.chatId, { type: "setting", id: "chat.model", value: m.id }))
          throw new Refused(
            "No page of this chat is open to switch its model menu. Tell the user to pick the model in the menu under the message box.",
          );
        return {
          text: `This chat answers with ${m.name} (${m.provider}) from the user's next message on (this answer still comes from the model it started with).`,
        };
      },
    };
  },
};
