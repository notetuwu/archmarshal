// Archmarshal's own tools: the models. Which there are and what each is doing (which run on this computer, which is
// loaded, how full this chat's context is), Strata's model started, stopped and started again with its context and
// thinking (the routes behind Settings → Local models → Strata, server/strata/), Ollama started (server/ollama/:
// it loads and lets go of its models by itself, so starting it is all that's done by hand), and the model of the chat
// that asks (the page's model menu, told through the turn: shared/types/, ChatEvent "setting"). The model a new chat
// starts with is a setting (settings/download.ts, model_default). Everything reaches the rest through reach.ts.
//
// A local model that starts or stops fills or frees the graphics card, and a chat working with it right now would be
// cut off: that's said in the question, and refused while one works unless the user's own words said to go ahead.
import type { OwnTool } from "../tools";
import { list } from "./list";
import { switchChat } from "./switch";
import { start, stop, restart, ollamaStart } from "./local";

export const modelTools: OwnTool[] = [list, switchChat, start, stop, restart, ollamaStart];
export { chatModel, pickModel } from "./pick";
