// What an added app asks of the models: the list it may pick from, a model got ready for it, and one answer asked here
// for it (so an app needs no keys and no model servers).
import type { ModelInfo, ModelMessage, Provider } from "../../shared/types";
import { askModel, findModel, isLocalUrl, listModels, providers, type Answer, type ToolDef } from "../ai";
import { APP_LEVEL } from "../share";
import { readSettings } from "../store";
import { loadedLocal, same } from "./loaded";
import { readyForApp } from "./room";

/** The provider a server's address belongs to: apps that talk to a server themselves know it by that. */
export function providerAt(base: string): Provider | null {
  const bare = (u: string) => u.replace(/\/+$/, "").replace(/\/v1$/, "").replace("//localhost", "//127.0.0.1");
  return providers().find((p) => p.baseUrl && bare(p.baseUrl) === bare(base)) || null;
}

/** GET /api/share/models: every model the chat's own menu has, with the server it answers at (for a local one), and the
 *  one an app should use unless the person picks another: the loaded one, else the one new chats start with. */
export async function modelsForApp() {
  const [{ models }, loaded] = await Promise.all([listModels(), loadedLocal()]),
    known = new Map(providers().map((p) => [p.id, p]));
  const isLoaded = (m: ModelInfo) =>
    loaded.some((l) => m.id.startsWith(`${l.providerId}::`) && same(l.model, m.id.slice(l.providerId.length + 2)));
  const list = models.map((m) => {
    const p = known.get(m.providerId);
    return {
      id: m.id,
      name: m.name,
      provider: m.provider,
      providerId: m.providerId,
      place: m.place,
      local: m.local,
      loaded: isLoaded(m),
      tools: m.tools,
      vision: m.vision,
      ...(m.thinking ? { thinking: m.thinking } : {}),
      ...(p && p.place !== "online" && !p.apiKey ? { kind: p.kind, url: p.baseUrl.replace(/\/v1$/, "") } : {}),
    };
  });
  const wanted = readSettings().ai.defaultModel;
  return {
    thinking: APP_LEVEL[readSettings().ai.strataEffort],
    models: list,
    current: (list.find((m) => m.loaded) || list.find((m) => m.id === wanted))?.id || "",
  };
}

/** POST /api/share/ready: an app is about to ask a model itself ({ model } as the list names it, or { url, name }). */
export async function readyRequest(b: any, signal: AbortSignal) {
  const found = typeof b?.model === "string" ? findModel(b.model) : null;
  const provider = found?.provider || (typeof b?.url === "string" ? providerAt(b.url) : null),
    model = found?.model || String(b?.name || "");
  // (A server on this computer that isn't in the settings isn't the app's to use.)
  if (!provider || !model) {
    if (typeof b?.url === "string" && !isLocalUrl(b.url)) return;
    throw new Error("That model isn't one of those set up here.");
  }
  await readyForApp(provider, model, signal, b.auto === true);
}

/** POST /api/share/chat: one answer of any model of the list, asked here, so an app needs no keys and no model servers. */
export async function chatForApp(b: any, signal: AbortSignal): Promise<Answer & { thinking: string }> {
  const found = findModel(String(b?.model || ""));
  if (!found) throw new Error("That model isn't set up here (any more). Pick another.");
  const messages = (Array.isArray(b.messages) ? b.messages : []).filter(
    (m: any) => ["system", "user", "assistant", "tool"].includes(m?.role) && typeof m.content === "string",
  ) as ModelMessage[];
  const tools = (Array.isArray(b.tools) ? b.tools : [])
    .filter((t: any) => typeof t?.name === "string")
    .map((t: any): ToolDef => ({
      name: t.name,
      description: String(t.description || ""),
      parameters: t.parameters || { type: "object", properties: {} },
    }));
  await readyForApp(found.provider, found.model, signal, b.auto === true);
  let thinking = "";
  const answer = await askModel({
    ...found,
    messages,
    tools,
    signal,
    onText: () => {},
    onThinking: (d) => {
      thinking += d;
    },
  });
  return { ...answer, thinking };
}
