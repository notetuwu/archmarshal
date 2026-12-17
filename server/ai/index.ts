// Talking to models. Where they come from, as in the trip planner: Ollama, other local servers found on their usual
// ports, the four services reached with an API key, and any server added by hand. Ollama is asked through its own
// API; everything else through the OpenAI chat API, which they all speak. One call streams one answer: text and
// thinking as they come, and the tools the model wants to call.
import { askClaude } from "../claude";
import { askOllama } from "./ollama";
import { askOpenAi } from "./openai";
import type { Ask } from "./types";

export { placeOfServer } from "../../shared/network";
export type { Answer, Ask, ToolDef } from "./types";
export { NoToolsError } from "./types";
export { CLOUD, KNOWN_LOCAL, findModel, isLocalUrl, providers } from "./providers";
export { lines } from "./http";
export { NETWORK_LIST_MS, keyModels } from "./models";
export { NETWORK_MENU_MS, listModels } from "./list";

export const askModel = (a: Ask) =>
  a.provider.kind === "ollama" ? askOllama(a) : a.provider.kind === "claude" ? askClaude(a) : askOpenAi(a);
