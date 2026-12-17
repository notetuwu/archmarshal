// Talking to models. Where they come from, as in the trip planner: Ollama, other local servers found on their usual
// ports, the four services reached with an API key, and any server added by hand. Ollama is asked through its own
// API; everything else through the OpenAI chat API, which they all speak. One call streams one answer: text and
// thinking as they come, and the tools the model wants to call.
import crypto from "node:crypto";
import { placeOfServer, type ModelPlace } from "../shared/network";
export { placeOfServer };
import type { CloudId, ModelInfo, ModelList, ModelMessage, Provider, Source, StrataEffort } from "../shared/types";
import { askClaude, claudeModels, findClaude } from "./claude";
import { canCode } from "./code/harness";
import { countGemini } from "./usage";
import { readSettings } from "./store";
import { roomFor } from "./local";
import { strataInstalled, strataReady } from "./strata";

export interface ToolDef {
  name: string;
  description: string;
  parameters: object;
}
export interface Answer {
  text: string;
  toolCalls: { id: string; name: string; args: Record<string, unknown> }[];
}
interface Ask {
  provider: Provider;
  model: string;
  messages: ModelMessage[];
  tools: ToolDef[];
  signal: AbortSignal;
  onText: (delta: string) => void;
  onThinking: (delta: string) => void;
  /** The model is told not to think (conversation mode's "Let it think" off). A server that can't switch it off is
   *  left as it is; the caller then leaves the thinking out of the answer. */
  noThink?: boolean;
  /** How much it thinks, when that isn't the settings' level (a conversation that has thinking on while it's off for chats). */
  level?: StrataEffort;
  /** At most this many tokens written (reading a conversation in ahead of time writes one). */
  most?: number;
}

/** Ollama models that can't have their thinking switched off (found by asking once, as in code/complete.ts). */
const noThinkOff = new Set<string>();

/** The model can't call tools: the caller asks again without them. */
export class NoToolsError extends Error {}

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

const auth = (p: Provider): Record<string, string> => (p.apiKey ? { Authorization: `Bearer ${p.apiKey}` } : {});
async function getJson(url: string, headers: Record<string, string>, ms: number): Promise<any> {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(ms) });
  if (!res.ok) throw new Error(`${res.status} ${(await res.text().catch(() => "")).slice(0, 160) || res.statusText}`);
  return res.json();
}

// What each service lists besides the models that can hold a conversation.
const NOT_CHAT = /embed|whisper|tts|dall-e|moderation|audio|realtime|transcribe|image|imagen|veo|aqa|rerank|guard/i;
const OPENAI_SKIP = /search|codex|instruct|babbage|davinci|-\d{4}-\d{2}-\d{2}$/;
const OPENROUTER_LABS = /^(anthropic|openai|google|qwen|deepseek|mistralai|meta-llama|x-ai|moonshotai|z-ai)\//;

/** How long a model list may take: a server on this computer answers at once or isn't running; another computer (a
 *  Raspberry Pi) may be slow; a service on the internet, in between. */
const wait = (p: Provider, here: number) =>
  p.place === "here" ? here : p.place === "network" ? NETWORK_LIST_MS : 10000;
export const NETWORK_LIST_MS = 8000;

async function modelsOf(p: Provider): Promise<ModelInfo[]> {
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

// The services' lists change rarely and cost a request each: kept a few minutes (per key). Local servers are asked
// every time, so a model just installed or a server just started shows at once. Other computers are asked every time
// too, but the menu doesn't wait long for one: what it listed last is used meanwhile (marked stale), and the answer,
// when it comes, is kept for next time.
const listed = new Map<string, { at: number; models: ModelInfo[]; ms?: number }>();
const asking = new Map<string, Promise<ModelInfo[]>>();
const failed = new Map<string, { at: number; error: string }>();
/** How long the list waits for another computer before it goes on with what that one listed last. */
export const NETWORK_MENU_MS = 2500;

/** One computer's models, asked once at a time; kept when they come, whoever is still waiting. */
function askNetwork(p: Provider, key: string): Promise<ModelInfo[]> {
  const now = asking.get(key);
  if (now) return now;
  const started = Date.now();
  const job = modelsOf(p)
    .then(
      (models) => {
        listed.set(key, { at: Date.now(), models, ms: Date.now() - started });
        failed.delete(key);
        return models;
      },
      (e) => {
        failed.set(key, { at: Date.now(), error: String((e as Error)?.message || e) });
        throw e;
      },
    )
    .finally(() => asking.delete(key));
  asking.set(key, job);
  return job;
}

const UNREACHABLE = /abort|timeout|fetch failed|ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|ENETUNREACH|ECONNRESET/i;
function noteOf(p: Provider, msg: string): string {
  if (UNREACHABLE.test(msg))
    return p.place === "here" ? "not running" : p.place === "network" ? "not answering" : "not reachable";
  return /^40[13]/.test(msg) ? "the key was refused" : msg.slice(0, 140);
}

export async function listModels(): Promise<ModelList> {
  const out: ModelList = { models: [], sources: [] };
  const ai = readSettings().ai;
  await Promise.all(
    providers().map(async (p) => {
      const group: Source["group"] =
        p.cloud || p.kind === "claude"
          ? "cloud"
          : p.id === "ollama" || p.id === "strata" || KNOWN_LOCAL.some(([id]) => id === p.id)
            ? "local"
            : p.place === "network"
              ? "network"
              : "server";
      const source: Source = { id: p.id, name: p.name, group, url: p.baseUrl, models: 0, note: "" };
      const key = `${p.id}|${p.baseUrl}|${(p.apiKey || "").slice(-8)}`,
        hit = listed.get(key);
      try {
        let models: ModelInfo[];
        if (p.place === "network") {
          const job = askNetwork(p, key);
          const got = await Promise.race([
            job.then(
              (m) => ({ m }),
              (e) => ({ e }),
            ),
            new Promise<null>((r) => setTimeout(r, NETWORK_MENU_MS, null)),
          ]);
          if (got && "m" in got) {
            models = got.m;
            source.ms = listed.get(key)?.ms;
          } else if (got) throw got.e;
          else if (hit) {
            models = hit.models;
            source.stale = true;
          } else {
            const last = failed.get(key);
            throw new Error(last ? last.error : "timeout");
          }
        } else {
          models = !p.local && hit && Date.now() - hit.at < 5 * 60_000 ? hit.models : await modelsOf(p);
          if (!p.local) listed.set(key, { at: Date.now(), models });
        }
        out.models.push(...models);
        // (Strata's installed models are listed while it serves none: it's "not running" all the same.)
        const asleep = p.id === "strata" && models.length > 0 && models.every((m) => m.starts);
        source.models = asleep ? 0 : models.length;
        if (!models.length) source.note = "running, no models yet";
        if (asleep) source.note = "not running";
      } catch (e) {
        source.note = noteOf(p, String((e as Error)?.message || e));
      }
      out.sources.push(source);
    }),
  );
  // Services without a key are listed too, so the page can say what's there to set up.
  for (const id of Object.keys(CLOUD) as CloudId[])
    if (!ai.keys[id])
      out.sources.push({ id, name: CLOUD[id].name, group: "cloud", url: CLOUD[id].baseUrl, models: 0, note: "no key" });
  // The person's own come first (this computer, then their other ones), then Claude's, then the other services, Google last.
  const rank = (p: Provider) =>
    p.place === "here"
      ? 0
      : p.place === "network"
        ? 1
        : p.kind === "claude"
          ? 2
          : p.cloud === "anthropic"
            ? 3
            : p.cloud === "gemini"
              ? 5
              : 4;
  const order = providers()
    .sort((a, b) => rank(a) - rank(b))
    .map((p) => p.id);
  // (Claude Code's models stay in the order it lists them: its default and newest first.)
  out.models.sort(
    (a, b) =>
      order.indexOf(a.providerId) - order.indexOf(b.providerId) ||
      (a.providerId === "claude-code" ? 0 : a.name.localeCompare(b.name)),
  );
  out.sources.sort(
    (a, b) => [...order, ...Object.keys(CLOUD)].indexOf(a.id) - [...order, ...Object.keys(CLOUD)].indexOf(b.id),
  );
  return out;
}

/** The lines of a streamed response, as they arrive. */
export async function* lines(res: Response) {
  const reader = res.body!.getReader(),
    dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) yield line;
    }
  }
  if (buf.trim()) yield buf.trim();
}

async function failure(res: Response): Promise<never> {
  const body = await res.text().catch(() => "");
  let msg = body.slice(0, 300);
  try {
    const j = JSON.parse(body);
    const e = Array.isArray(j) ? j[0]?.error : j.error;
    msg = typeof e === "string" ? e : e?.message || msg;
  } catch {
    /* plain text */
  }
  if (/does not support tools|tool(s)? (use|calling) is not supported|No endpoints found that support tool/i.test(msg))
    throw new NoToolsError(msg);
  throw new Error(msg || `${res.status} ${res.statusText}`);
}

async function askOllama(a: Ask): Promise<Answer> {
  const messages = a.messages.map((m) =>
    m.role === "assistant" && m.toolCalls?.length
      ? {
          role: "assistant",
          content: m.content,
          tool_calls: m.toolCalls.map((c) => ({ function: { name: c.name, arguments: c.args } })),
        }
      : m.role === "tool"
        ? { role: "tool", content: m.content, tool_name: m.toolName }
        : { role: m.role, content: m.content, ...(m.images?.length ? { images: m.images.map((i) => i.data) } : {}) },
  );
  await roomFor(a.provider, a.model);
  const send = (noThink: boolean) =>
    fetch(`${a.provider.baseUrl}/api/chat`, {
      method: "POST",
      signal: a.signal,
      headers: { "Content-Type": "application/json", ...auth(a.provider) },
      body: JSON.stringify({
        model: a.model,
        messages,
        stream: true,
        options: { num_ctx: readSettings().ai.numCtx },
        ...(a.tools.length ? { tools: a.tools.map((t) => ({ type: "function", function: t })) } : {}),
        ...(noThink ? { think: false } : {}),
      }),
    });
  const quiet = a.noThink || (a.level || readSettings().ai.strataEffort) === "off";
  let res = await send(quiet && !noThinkOff.has(a.model));
  if (!res.ok && quiet && !noThinkOff.has(a.model)) {
    // (A model that can't have its thinking switched off says so: left as it is from then on.)
    const why = await res
      .clone()
      .text()
      .catch(() => "");
    if (/think/i.test(why)) {
      noThinkOff.add(a.model);
      res = await send(false);
    }
  }
  if (!res.ok) await failure(res);
  const out: Answer = { text: "", toolCalls: [] };
  for await (const line of lines(res)) {
    let d: any;
    try {
      d = JSON.parse(line);
    } catch {
      continue;
    }
    if (d.error) throw new Error(String(d.error));
    const m = d.message || {};
    if (m.thinking) a.onThinking(m.thinking);
    if (m.content) {
      out.text += m.content;
      a.onText(m.content);
    }
    for (const c of m.tool_calls || []) {
      if (c?.function?.name)
        out.toolCalls.push({
          id: crypto.randomUUID().slice(0, 8),
          name: c.function.name,
          args: typeof c.function.arguments === "object" && c.function.arguments ? c.function.arguments : {},
        });
    }
    // It stopped because its context was full, before a word of the answer: it thought the room away (seen with a
    // skill's text in a 16,384-token context). Said, not shown as an empty answer.
    if (d.done && d.done_reason === "length" && !out.text.trim() && !out.toolCalls.length) {
      throw new Error(
        `${a.model} used up its room (${readSettings().ai.numCtx.toLocaleString()} tokens of context) thinking and never got to the answer. Give it more under Settings → Chat → Context for Ollama models, then ask again.`,
      );
    }
  }
  return out;
}

async function askOpenAi(a: Ask): Promise<Answer> {
  const effort = a.level || readSettings().ai.strataEffort;
  const messages = a.messages.map((m) =>
    m.role === "assistant" && m.toolCalls?.length
      ? {
          role: "assistant",
          content: m.content || null,
          tool_calls: m.toolCalls.map((c) => ({
            id: c.id,
            type: "function",
            function: { name: c.name, arguments: JSON.stringify(c.args) },
          })),
        }
      : m.role === "tool"
        ? { role: "tool", tool_call_id: m.toolCallId, content: m.content }
        : m.images?.length
          ? {
              role: m.role,
              content: [
                { type: "text", text: m.content },
                ...m.images.map((i) => ({ type: "image_url", image_url: { url: `data:${i.type};base64,${i.data}` } })),
              ],
            }
          : { role: m.role, content: m.content },
  );
  // (Strata serves one model at a time: the one this is for is started first when it isn't the one running.)
  if (a.provider.id === "strata") await strataReady(a.model, a.signal);
  const res = await fetch(`${a.provider.baseUrl}/chat/completions`, {
    method: "POST",
    signal: a.signal,
    headers: { "Content-Type": "application/json", ...auth(a.provider) },
    body: JSON.stringify({
      model: a.model,
      messages,
      stream: true,
      ...(a.tools.length ? { tools: a.tools.map((t) => ({ type: "function", function: t })) } : {}),
      // (Strata answers a request without sampling settings at the model card's temperature of 1.0, and its release
      // notes say a reply then sometimes skips a tool call: with tools, a lower one is asked for.)
      ...(a.provider.id === "strata" && a.tools.length ? { temperature: 0.6 } : {}),
      // (Local servers are llama.cpp's kind: this keeps a thinking model from thinking when it was told not to,
      // as for code completion, code/complete.ts. Online services have no such switch.)
      ...(a.most ? { max_tokens: a.most } : {}),
      // (Strata is told the level with every request, so a change counts from the next message, without a new start.)
      ...((a.noThink || (a.provider.id === "strata" && effort === "off")) && a.provider.place !== "online"
        ? { chat_template_kwargs: { enable_thinking: false } }
        : a.provider.id === "strata"
          ? { reasoning_effort: effort }
          : {}),
    }),
  });
  // (A Gemini key's requests a day are limited per model, and Google doesn't say how many were made: counted here.)
  if (a.provider.cloud === "gemini" && res.ok) countGemini(a.model);
  if (!res.ok) await failure(res);
  const out: Answer = { text: "", toolCalls: [] };
  const calls: { id: string; name: string; args: string }[] = [];
  for await (const line of lines(res)) {
    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (data === "[DONE]") break;
    let d: any;
    try {
      d = JSON.parse(data);
    } catch {
      continue;
    }
    if (d.error) throw new Error(d.error.message || String(d.error));
    const delta = d.choices?.[0]?.delta || {};
    const thought = delta.reasoning_content || delta.reasoning;
    if (typeof thought === "string" && thought) a.onThinking(thought);
    if (typeof delta.content === "string" && delta.content) {
      out.text += delta.content;
      a.onText(delta.content);
    }
    for (const c of delta.tool_calls || []) {
      const slot = (calls[c.index ?? 0] ||= { id: "", name: "", args: "" });
      if (c.id) slot.id = c.id;
      if (c.function?.name) slot.name += c.function.name;
      if (c.function?.arguments) slot.args += c.function.arguments;
    }
  }
  for (const c of calls.filter((c) => c?.name)) {
    let args: Record<string, unknown> = {};
    try {
      args = JSON.parse(c.args || "{}");
    } catch {
      /* left empty: the tool says what's missing */
    }
    out.toolCalls.push({ id: c.id || crypto.randomUUID().slice(0, 8), name: c.name, args });
  }
  return out;
}

export const askModel = (a: Ask) =>
  a.provider.kind === "ollama" ? askOllama(a) : a.provider.kind === "claude" ? askClaude(a) : askOpenAi(a);
