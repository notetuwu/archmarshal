// One source's own list of models: each kind of server and service is asked its own way, and what can't hold a
// conversation is left out.
import type { CloudId, ModelInfo, Provider } from "../../shared/types";
import { claudeModels } from "../claude";
import { canCode } from "../code/harness";
import { strataInstalled } from "../strata";
import { auth, getJson } from "./http";
import { providers } from "./providers";

// What each service lists besides the models that can hold a conversation.
const NOT_CHAT = /embed|whisper|tts|dall-e|moderation|audio|realtime|transcribe|image|imagen|veo|aqa|rerank|guard/i;
const OPENAI_SKIP = /search|codex|instruct|babbage|davinci|-\d{4}-\d{2}-\d{2}$/;
const OPENROUTER_LABS = /^(anthropic|openai|google|qwen|deepseek|mistralai|meta-llama|x-ai|moonshotai|z-ai)\//;

/** How long a model list may take: a server on this computer answers at once or isn't running; another computer (a
 *  Raspberry Pi) may be slow; a service on the internet, in between. */
const wait = (p: Provider, here: number) =>
  p.place === "here" ? here : p.place === "network" ? NETWORK_LIST_MS : 10000;
export const NETWORK_LIST_MS = 8000;

export async function modelsOf(p: Provider): Promise<ModelInfo[]> {
  const info = (model: string, name = model, more: Partial<ModelInfo> = {}): ModelInfo => ({
    id: `${p.id}::${model}`,
    name,
    provider: p.name,
    providerId: p.id,
    local: p.local,
    place: p.place,
    ...(canCode(p) ? { code: true } : {}),
    ...more,
  });
  if (p.kind === "claude")
    return (await claudeModels()).map(([id, name]) => info(id, name, { tools: true, vision: true }));
  if (p.kind === "ollama") {
    const d = await getJson(`${p.baseUrl}/api/tags`, auth(p), wait(p, 1500));
    return (d.models || [])
      .filter((m: any) => !/embed/i.test(m.name))
      .map((m: any) =>
        info(
          m.name,
          m.name,
          Array.isArray(m.capabilities)
            ? {
                tools: m.capabilities.includes("tools"),
                vision: m.capabilities.includes("vision"),
                ...(m.capabilities.includes("thinking") ? { thinking: "onoff" as const } : {}),
              }
            : {},
        ),
      );
  }
  if (p.id === "strata") {
    // What it serves now, and every other model it has installed: picking one of those starts Strata with it.
    const served: string[] | null = await getJson(`${p.baseUrl}/models`, auth(p), 1200).then(
      (d) => (Array.isArray(d?.data) ? d.data : []).map((m: any) => String(m?.id || "")).filter(Boolean),
      () => null,
    );
    const rest = (await strataInstalled()).filter(
      (id) => !(served || []).some((s) => s.toLowerCase() === id.toLowerCase()),
    );
    if (!served && !rest.length) throw new Error("fetch failed");
    return [
      ...(served || []).map((id) => info(id, id, { running: true, thinking: "levels" })),
      ...rest.map((id) => info(id, id, { starts: true, thinking: "levels" })),
    ];
  }
  if (p.cloud === "anthropic") {
    // (Its model list wants Anthropic's own headers; chatting goes through its OpenAI-compatible endpoint.)
    const d = await getJson(
      `${p.baseUrl}/models?limit=100`,
      { "x-api-key": p.apiKey || "", "anthropic-version": "2023-06-01" },
      10000,
    );
    return (d.data || [])
      .filter((m: any) => String(m.id).startsWith("claude-"))
      .map((m: any) => info(m.id, m.display_name || m.id, { tools: true, vision: true }));
  }
  const d = await getJson(`${p.baseUrl}/models`, auth(p), wait(p, 1200));
  let list: any[] = (Array.isArray(d?.data) ? d.data : []).filter((m: any) => m?.id && !NOT_CHAT.test(m.id));
  if (p.cloud === "openai")
    list = list
      .filter((m) => /^(gpt-|o\d)/.test(m.id) && !OPENAI_SKIP.test(m.id))
      .sort((a, b) => (b.created || 0) - (a.created || 0))
      .slice(0, 25);
  if (p.cloud === "openrouter")
    list = list
      .filter((m) => OPENROUTER_LABS.test(m.id) && (m.supported_parameters || []).includes("tools"))
      .sort((a, b) => (b.created || 0) - (a.created || 0))
      .slice(0, 40);
  if (p.cloud === "gemini") list = list.filter((m) => /gemini/i.test(m.id));
  return list.map((m) =>
    info(
      String(m.id).replace(/^models\//, ""),
      p.cloud === "openrouter" ? m.name || m.id : String(m.id).replace(/^models\//, ""),
    ),
  );
}

/** The names of the models a service's key can use (its own list). */
export async function keyModels(id: CloudId): Promise<string[]> {
  const p = providers().find((x) => x.cloud === id);
  return p ? (await modelsOf(p)).map((m) => m.id.slice(m.id.indexOf("::") + 2)) : [];
}
