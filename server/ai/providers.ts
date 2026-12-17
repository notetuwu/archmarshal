// Where models come from: Ollama, Strata, other local servers on their usual ports, the services reached with a key,
// Claude Code, and servers added by hand. Read from the settings each time.
import { placeOfServer, type ModelPlace } from "../../shared/network";
import type { CloudId, Provider } from "../../shared/types";
import { findClaude } from "../claude";
import { readSettings } from "../store";

export const CLOUD: Record<CloudId, { name: string; baseUrl: string }> = {
  gemini: { name: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai" },
  anthropic: { name: "Anthropic", baseUrl: "https://api.anthropic.com/v1" },
  openai: { name: "OpenAI", baseUrl: "https://api.openai.com/v1" },
  openrouter: { name: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1" },
};
/** Local servers that speak the OpenAI API, on their usual ports (the trip planner looks in the same places). */
export const KNOWN_LOCAL: [id: string, name: string, base: string][] = [
  ["lmstudio", "LM Studio", "http://127.0.0.1:1234"],
  ["llamacpp", "llama.cpp / LocalAI", "http://127.0.0.1:8080"],
  ["jan", "Jan", "http://127.0.0.1:1337"],
  ["vllm", "vLLM", "http://127.0.0.1:8000"],
  ["koboldcpp", "KoboldCpp", "http://127.0.0.1:5001"],
  ["textgen", "text-generation-webui", "http://127.0.0.1:5000"],
  ["gpt4all", "GPT4All", "http://127.0.0.1:4891"],
];
export const isLocalUrl = (u: string) => /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/.test(u);

/** A place for Ollama or Strata at the address set: on this computer, or (when the address was pointed elsewhere)
 *  another computer of the person's. Never "online": they're the person's own servers. */
const ownPlace = (url: string): ModelPlace => (isLocalUrl(url) ? "here" : "network");

/** Everywhere models can come from, as the settings stand. */
export function providers(): Provider[] {
  const ai = readSettings().ai;
  return [
    {
      id: "ollama",
      kind: "ollama",
      name: "Ollama",
      baseUrl: ai.ollamaUrl,
      local: isLocalUrl(ai.ollamaUrl),
      place: ownPlace(ai.ollamaUrl),
    },
    // Strata (Settings installs it, and gets and runs its models): the model it serves, over the OpenAI chat API.
    {
      id: "strata",
      kind: "openai",
      name: "Strata",
      baseUrl: `${ai.strataUrl}/v1`,
      local: isLocalUrl(ai.strataUrl),
      place: ownPlace(ai.strataUrl),
    },
    // (Strata's usual port is llama.cpp's too: what answers there is listed once, as Strata.)
    ...(ai.findLocal
      ? KNOWN_LOCAL.filter(([, , base]) => base !== ai.strataUrl).map(([id, name, base]): Provider => ({
          id,
          kind: "openai",
          name,
          baseUrl: `${base}/v1`,
          local: true,
          place: "here",
        }))
      : []),
    ...(Object.keys(CLOUD) as CloudId[])
      .filter((id) => ai.keys[id])
      .map((id): Provider => ({
        id,
        kind: "openai",
        name: CLOUD[id].name,
        baseUrl: CLOUD[id].baseUrl,
        apiKey: ai.keys[id],
        local: false,
        place: "online",
        cloud: id,
      })),
    // Claude Code, when it's on this computer: the person's Claude plan, no key.
    ...(findClaude()
      ? [
          {
            id: "claude-code",
            kind: "claude",
            name: "Claude Code",
            baseUrl: "",
            local: false,
            place: "online",
          } satisfies Provider,
        ]
      : []),
    // Servers added by hand: on this computer, on another computer of the person's (Settings → Local models → Other
    // computers), or online (Settings → Online models → Other servers).
    ...ai.servers.map((s): Provider => {
      const place = placeOfServer(s);
      return {
        id: s.id,
        kind: s.kind || "openai",
        name: s.name,
        baseUrl: s.baseUrl,
        apiKey: s.apiKey,
        local: place === "here",
        place,
      };
    }),
  ];
}

export function findModel(id: string): { provider: Provider; model: string } | null {
  const at = id.indexOf("::");
  const provider = providers().find((p) => p.id === id.slice(0, at));
  return at > 0 && provider ? { provider, model: id.slice(at + 2) } : null;
}
