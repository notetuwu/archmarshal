// Archmarshal's own tools: the models. Which there are and what each is doing (which run on this computer, which is
// loaded, how full this chat's context is), Strata's model started, stopped and started again with its context and
// thinking (the routes behind Settings → Local models → Strata, server/strata.ts), Ollama started (server/ollama.ts:
// it loads and lets go of its models by itself, so starting it is all that's done by hand), and the model of the chat
// that asks (the page's model menu, told through the turn: shared/types.ts, ChatEvent "setting"). The model a new chat
// starts with is a setting (settings.ts, model_default). Everything reaches the rest through reach.ts.
//
// A local model that starts or stops fills or frees the graphics card, and a chat working with it right now would be
// cut off: that's said in the question, and refused while one works unless the user's own words said to go ahead.
import type { ContextUse, ModelInfo } from "../../shared/types";
import { readChat, readSettings, writeSettings } from "../store";
import { reach } from "./reach";
import type { OwnContext, OwnResult, OwnTool, Proposal } from "./tools";
import { Refused } from "./where";

const str = (description: string) => ({ type: "string", description });
const text = (v: unknown, max = 200) =>
  typeof v === "string"
    ? v
        .replace(/[\u0000-\u001f]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max)
    : typeof v === "number"
      ? String(v)
      : "";
const yes = (v: unknown) => v === true || v === "true";
const n = (v: number) => v.toLocaleString("en");
const kTokens = (t: number) => (t >= 1048576 && t % 1048576 === 0 ? `${t / 1048576}M` : `${Math.round(t / 1024)}k`);
const gb = (b: number) => `${(b / 1e9).toFixed(1)} GB`;
const THINKING: Record<string, string> = { off: "Off", low: "Low", high: "High", xhigh: "Max" };

/** The model a chat answers with now: its running turn's, else its last answer's. */
export function chatModel(chatId: string): string {
  const r = reach.runs().find((x) => x.chatId === chatId);
  if (r?.model) return r.model;
  return readChat(chatId)?.messages.findLast((m) => m.role === "assistant" && m.model)?.model || "";
}

/** The model a model means: its id ("claude-code::haiku"), its name, or words of it ("haiku", "qwen 8b"). Several of
 *  one name (one model offered through two providers): the one from the provider of `near`, else the first listed. */
export async function pickModel(said: unknown, near = "", list?: ModelInfo[]): Promise<ModelInfo> {
  const q = text(said, 300),
    low = q.toLowerCase();
  if (!q) throw new Refused("Say which model: its name or id (models_list lists them).");
  const all = list ?? (await reach.models()).models;
  const exact = all.find((m) => m.id.toLowerCase() === low);
  if (exact) return exact;
  const words = low.split(/[\s,]+/).filter(Boolean);
  const named = all.filter(
    (m) => m.name.toLowerCase() === low || m.id.slice(m.id.indexOf("::") + 2).toLowerCase() === low,
  );
  const hits = named.length
    ? named
    : all.filter((m) => words.every((w) => `${m.name} ${m.id} ${m.provider}`.toLowerCase().includes(w)));
  if (hits.length === 1) return hits[0];
  if (!hits.length)
    throw new Refused(`No model called "${q.slice(0, 80)}" answers right now. models_list lists the ones there are.`);
  const nearBy = hits.filter((m) => near && m.providerId === near.slice(0, near.indexOf("::")));
  if (nearBy.length === 1) return nearBy[0];
  if (new Set(hits.map((m) => m.name.toLowerCase())).size === 1) return hits[0];
  throw new Refused(
    `Several models fit "${q.slice(0, 80)}": ${hits
      .slice(0, 8)
      .map((m) => `${m.name} (${m.provider}, id ${m.id})`)
      .join("; ")}. Ask the user which, or give its id.`,
  );
}

/** The chats at work with a Strata model right now (a turn whose model isn't known counts: it may be one). */
function onStrata(): { id: string; title: string }[] {
  return reach
    .runs()
    .filter((r) => (r.state === "working" || r.state === "waiting") && (!r.model || r.model.startsWith("strata::")))
    .map((r) => ({ id: r.chatId, title: readChat(r.chatId)?.title || "a chat" }));
}
const saidChats = (list: { id: string; title: string }[], me: string) =>
  list.map((c) => (c.id === me ? "this very chat" : `"${c.title}"`)).join(", ");
/** Refused while chats work with Strata's model, unless the user's words said to go ahead. */
function guardBusy(a: Record<string, unknown>, ctx: OwnContext, doing: string): string {
  const busy = onStrata();
  if (!busy.length) return "";
  if (!yes(a.even_if_working))
    throw new Refused(
      `${busy.length === 1 ? "A chat is" : `${busy.length} chats are`} working with Strata's model right now (${saidChats(busy, ctx.chatId)}): ${doing} would cut ${busy.length === 1 ? "it" : "them"} off mid-answer. Nothing was done. Tell the user; only if they say in their own words to do it anyway, call this again with even_if_working true.`,
    );
  return ` ${saidChats(busy, ctx.chatId).replace(/^./, (c) => c.toUpperCase())} ${busy.length === 1 ? "is" : "are"} working with it right now and would be cut off.`;
}

interface StrataNow {
  running: boolean;
  serving: string[];
  busy: boolean;
  stopsAt: number;
  managed: boolean;
  job: null | { model: string; phase: string; line: string; error: string };
}
async function strataNow(): Promise<StrataNow> {
  const r = await reach.route("GET", "/api/strata/now");
  if (r.status !== 200 || !r.body) throw new Refused("Strata's state couldn't be read.");
  return r.body as StrataNow;
}
/** Strata is here and started from this computer; else why not. */
function managed(now: StrataNow) {
  if (!now.managed)
    throw new Refused(
      "Strata isn't installed here, or its address in Settings is another computer (its models are started there). The user can look at Settings → Local models → Strata.",
    );
  if (now.job?.phase === "running")
    throw new Refused(
      `Strata is busy starting ${now.job.model} (${now.job.line}). Wait for it; Settings → Local models → Strata shows how far it is.`,
    );
}

/** A context size as the model says it ("128k", "1M", 131072); undefined when none was said. */
function contextOf(v: unknown): number | undefined {
  const s = text(v, 20)
    .toLowerCase()
    .replace(/[\s,_]/g, "")
    .replace(/tokens?$/, "");
  if (!s) return undefined;
  const m = s.match(/^(\d+(?:\.\d+)?)(k|m)?$/);
  if (!m) throw new Refused(`"${text(v, 20)}" isn't a context size: say it like 32k, 128k, 256k or 1M.`);
  const t = Math.round(Number(m[1]) * (m[2] === "m" ? 1048576 : m[2] === "k" ? 1024 : 1));
  if (t < 4096 || t > 8388608) throw new Refused("Strata's context is 4k to 8192k tokens.");
  return t;
}
function thinkingOf(v: unknown): string | undefined {
  const s = text(v, 20).toLowerCase();
  if (!s) return undefined;
  const hit = Object.entries(THINKING).find(
    ([k, label]) => k === s || label.toLowerCase() === s || (k === "xhigh" && s === "most"),
  );
  if (!hit) throw new Refused(`Strata's thinking is one of Off, Low, High or Most, not "${text(v, 20)}".`);
  return hit[0];
}
const withWhat = (ctxT: number, effort: string) => `context ${kTokens(ctxT)}, thinking ${THINKING[effort] || effort}`;

const list: OwnTool = {
  name: "models_list",
  label: ["Look at the models", "Looking at the models", "Looked at the models"],
  kinds: ["chat", "code", "talk"],
  risk: "reads",
  description:
    "The models there are and what each is doing: the one this chat answers with and how full its context is, the one a new chat starts with, the models on this computer (Strata's: which one is loaded, its context and thinking, when it's stopped if unused; Ollama's: which are loaded and how much of the graphics card they take), the models over the internet, and which chats are working with a local model right now.",
  parameters: { type: "object", properties: {} },
  run: async (_a, ctx) => {
    const [models, now, loaded, served] = await Promise.all([
      reach.models(),
      strataNow().catch(() => null),
      reach.ollamaLoaded(),
      reach.strataContext(),
    ]);
    const ai = readSettings().ai,
      mine = chatModel(ctx.chatId),
      byId = (id: string) => models.models.find((m) => m.id === id);
    const say = (id: string) => {
      const m = byId(id);
      return m ? `${m.name} (${m.provider}; id ${m.id})` : id ? `${id} (not answering right now)` : "none";
    };
    const out: string[] = [];
    // This chat, and how full it is.
    let fill = "";
    const chat = readChat(ctx.chatId);
    try {
      let use: ContextUse | null | undefined = chat?.code?.context;
      if (!use && chat && mine) {
        const { contextUse } = await import("../chat");
        const { findModel } = await import("../ai");
        const f = findModel(mine);
        if (f) use = contextUse(chat, f.provider);
      }
      if (use?.budget)
        fill = `; its context: about ${n(use.used)} of ${n(use.budget)} tokens (${Math.round((use.used / use.budget) * 100)}%)`;
    } catch {
      /* not known */
    }
    out.push(`This chat answers with: ${say(mine)}${fill}.`);
    out.push(
      `A new chat starts with: ${ai.defaultModel ? say(ai.defaultModel) : "the first model that can use tools (none set)"}.`,
    );
    // On this computer.
    const local = models.models.filter((m) => m.local),
      strata = local.filter((m) => m.providerId === "strata"),
      ollama = local.filter((m) => m.providerId === "ollama");
    out.push("\nOn this computer:");
    if (strata.length || now?.managed) {
      const serving = now?.serving || [];
      const job = now?.job?.phase === "running" ? ` Starting ${now.job.model} now: ${now.job.line}.` : "";
      const stops = now?.stopsAt
        ? ` It's stopped at ${new Date(now.stopsAt).toTimeString().slice(0, 5)} if nobody asks it anything until then.`
        : serving.length && !ai.strataIdle
          ? " It stays loaded until it's stopped."
          : "";
      out.push(
        `- Strata: ${serving.length ? `serving ${serving.join(", ")}${served ? `, started with a context of ${kTokens(served)} tokens` : ""}${now?.busy ? ", answering right now" : ""}.${stops}` : "no model loaded."}${job} Set for the next start: ${withWhat(ai.strataCtx, ai.strataEffort)}.` +
          (strata.length
            ? ` Installed: ${strata.map((m) => `${m.name}${m.running ? " (running)" : ""}`).join(", ")}.`
            : ""),
      );
    }
    if (loaded || ollama.length) {
      out.push(
        `- Ollama: ${loaded ? "running" : "not running"}${loaded?.length ? `; loaded now: ${loaded.map((m) => `${m.name} (${gb(m.vram || m.size)} on the graphics card${m.context ? `, context ${n(m.context)}` : ""})`).join(", ")}` : loaded ? "; nothing loaded" : ""}. Installed: ${ollama.map((m) => m.name).join(", ") || "none"}. Context asked of its models: ${n(ai.numCtx)} tokens.`,
      );
    }
    const others = local.filter((m) => m.providerId !== "strata" && m.providerId !== "ollama");
    if (others.length) out.push(`- Other local servers: ${others.map((m) => `${m.name} (${m.provider})`).join(", ")}.`);
    if (!strata.length && !ollama.length && !others.length && !loaded && !now?.managed) out.push("- none found.");
    // On the person's other computers (their names and whether they answer; never their addresses or keys).
    const near = models.models.filter((m) => m.place === "network"),
      at = new Map<string, ModelInfo[]>();
    for (const m of near) at.set(m.provider, [...(at.get(m.provider) || []), m]);
    const silent = models.sources.filter((s) => s.group === "network" && !s.models);
    if (at.size || silent.length) {
      out.push("\nOn the user's other computers (used when they answer; never started from here):");
      out.push(
        ...[...at].map(
          ([p, ms]) =>
            `- ${p}: ${ms
              .slice(0, 30)
              .map((m) => `${m.name} (id ${m.id})`)
              .join(
                ", ",
              )}${models.sources.find((s) => s.name === p)?.stale ? " (it didn't answer just now: listed from before)" : ""}`,
        ),
      );
      out.push(
        ...silent.map((s) => `- ${s.name}: ${s.note === "not answering" ? "isn't answering" : s.note || "no models"}`),
      );
    }
    // Over the internet, by where.
    const cloud = models.models.filter((m) => m.place === "online"),
      by = new Map<string, ModelInfo[]>();
    for (const m of cloud) by.set(m.provider, [...(by.get(m.provider) || []), m]);
    out.push("\nOver the internet:");
    out.push(
      ...[...by].map(
        ([p, ms]) =>
          `- ${p}: ${ms
            .slice(0, 30)
            .map((m) => `${m.name} (id ${m.id})`)
            .join(", ")}${ms.length > 30 ? ` and ${ms.length - 30} more` : ""}`,
      ),
    );
    if (!by.size) out.push("- none.");
    const missing = models.sources.filter((s) => !s.models && s.note).map((s) => `${s.name} (${s.note})`);
    if (missing.length) out.push(`Not available: ${missing.join(", ")}.`);
    const busy = onStrata();
    if (busy.length) out.push(`\nWorking with Strata's model right now: ${saidChats(busy, ctx.chatId)}.`);
    return { text: out.join("\n") };
  },
};

const switchChat: OwnTool = {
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

const BUSY_PARAM = {
  type: "boolean",
  description:
    "Only true when the user said in their own words to do it even though a chat is working with Strata's model (it would be cut off). Never on your own.",
};

const start: OwnTool = {
  name: "strata_start",
  label: ["Start a model in Strata", "Starting a model in Strata", "Started a model in Strata"],
  kinds: ["chat", "code", "talk"],
  risk: "changes Archmarshal",
  about: (a) => text(a.model),
  description:
    "Starts one of Strata's installed models on this computer (Strata serves one model at a time: it takes the place of the one loaded), with a context size and thinking level when the user says them (else as Settings has them). It fills the graphics card's memory. The user is asked first. Refused while a chat works with Strata's model, unless the user's words said to go ahead.",
  parameters: {
    type: "object",
    properties: {
      model: str("The installed Strata model (models_list): its name or id."),
      context: str("The context size, like 32k, 128k, 256k or 1M (left out: Settings' one)."),
      thinking: {
        type: "string",
        enum: ["off", "low", "high", "most"],
        description: "How long it thinks before each answer (left out: Settings' one).",
      },
      even_if_working: BUSY_PARAM,
    },
    required: ["model"],
  },
  run: async (a, ctx): Promise<OwnResult | Proposal> => {
    const now = await strataNow();
    managed(now);
    const installed = (await reach.models()).models.filter((m) => m.providerId === "strata");
    if (!installed.length)
      throw new Refused("Strata has no model installed. The user gets one in Settings → Local models → Strata.");
    const m = await pickModel(a.model, "strata::", installed),
      name = m.id.slice(m.id.indexOf("::") + 2);
    const ai = readSettings().ai,
      ctxT = contextOf(a.context) ?? ai.strataCtx,
      effort = thinkingOf(a.thinking) ?? ai.strataEffort;
    const changes = ctxT !== ai.strataCtx || effort !== ai.strataEffort,
      serving = now.serving.some((s) => s.toLowerCase() === name.toLowerCase());
    if (serving && !changes)
      return { text: `Strata serves ${name} already (${withWhat(ai.strataCtx, ai.strataEffort)}).` };
    const busy = now.serving.length
      ? guardBusy(a, ctx, serving ? `starting it again` : `starting ${name} in place of ${now.serving[0]}`)
      : "";
    return {
      ask: `${serving ? `Start ${name} in Strata again` : `Start ${name} in Strata`} (${withWhat(ctxT, effort)})? It loads into the graphics card's memory${now.serving.length && !serving ? `, in place of ${now.serving[0]}, which stops` : ""}, and takes about 20 seconds (longer the first time).${busy}`,
      go: async () => {
        if (changes) writeSettings({ ai: { strataCtx: ctxT, strataEffort: effort } });
        const r = serving
          ? await reach.route("POST", "/api/strata/restart", {})
          : await reach.route("POST", "/api/strata/use", { id: m.id.slice(m.id.indexOf("::") + 2), force: true });
        if (r.status >= 300)
          throw new Refused(
            `Strata didn't start it: ${r.body?.error || `status ${r.status}`}${changes ? " (the context and thinking were saved in Settings for the next start)" : ""}.`,
          );
        return {
          text: `Strata is starting ${name} (${withWhat(ctxT, effort)}): about 20 seconds, longer the first time. Settings → Local models → Strata shows how far it is; a chat that asks it meanwhile waits for it.`,
        };
      },
    };
  },
};

const stop: OwnTool = {
  name: "strata_stop",
  label: ["Stop Strata's model", "Stopping Strata's model", "Stopped Strata's model"],
  kinds: ["chat", "code", "talk"],
  risk: "changes Archmarshal",
  description:
    "Stops the model Strata serves, which frees the graphics card's memory (a chat that asks it later starts it again, in about 20 seconds). The user is asked first. Refused while a chat works with it, unless the user's words said to go ahead.",
  parameters: { type: "object", properties: { even_if_working: BUSY_PARAM } },
  run: async (a, ctx): Promise<OwnResult | Proposal> => {
    const now = await strataNow();
    if (!now.managed)
      throw new Refused(
        "Strata isn't installed here, or its address in Settings is another computer: it's stopped there.",
      );
    const starting = now.job?.phase === "running";
    if (!now.serving.length && !starting) return { text: "Strata serves no model: nothing to stop." };
    const what = now.serving[0] || now.job?.model || "its model";
    const busy = guardBusy(a, ctx, `stopping ${what}`);
    return {
      ask: `Stop ${what} in Strata${starting ? " (it's being started right now: that's cancelled)" : ""}? That frees the graphics card's memory; a chat that asks it later starts it again (about 20 seconds).${busy}`,
      go: async () => {
        const r = await reach.route("POST", "/api/strata/stop", {});
        if (r.status >= 300) throw new Refused(`Strata didn't stop it: ${r.body?.error || `status ${r.status}`}.`);
        return { text: `Stopped ${what}: the graphics card's memory is free.` };
      },
    };
  },
};

const restart: OwnTool = {
  name: "strata_restart",
  label: ["Start Strata's model again", "Starting Strata's model again", "Started Strata's model again"],
  kinds: ["chat", "code", "talk"],
  risk: "changes Archmarshal",
  description:
    "Starts the model Strata runs (or ran last) again, with a new context size or thinking level when the user says them (a change of those only applies when a model starts), or to lay it out anew on the memory that's free now when it got slow. The user is asked first. Refused while a chat works with it, unless the user's words said to go ahead.",
  parameters: {
    type: "object",
    properties: {
      context: str("The context size, like 32k, 128k, 256k or 1M (left out: Settings' one)."),
      thinking: {
        type: "string",
        enum: ["off", "low", "high", "most"],
        description: "How long it thinks before each answer (left out: Settings' one).",
      },
      even_if_working: BUSY_PARAM,
    },
  },
  run: async (a, ctx): Promise<OwnResult | Proposal> => {
    const now = await strataNow();
    managed(now);
    const ai = readSettings().ai,
      last = ai.strataModel.split("/")[1];
    if (!last) throw new Refused("No Strata model was run here yet: start one with strata_start.");
    const ctxT = contextOf(a.context) ?? ai.strataCtx,
      effort = thinkingOf(a.thinking) ?? ai.strataEffort,
      what = now.serving[0] || last;
    const busy = now.serving.length ? guardBusy(a, ctx, `starting ${what} again`) : "";
    return {
      ask: `Start ${what} in Strata again (${withWhat(ctxT, effort)})? It's stopped and loaded anew into the graphics card's memory, which takes about 20 seconds.${busy}`,
      go: async () => {
        if (ctxT !== ai.strataCtx || effort !== ai.strataEffort)
          writeSettings({ ai: { strataCtx: ctxT, strataEffort: effort } });
        const r = await reach.route("POST", "/api/strata/restart", {});
        if (r.status >= 300)
          throw new Refused(`Strata didn't start it again: ${r.body?.error || `status ${r.status}`}.`);
        return {
          text: `Strata is starting ${r.body?.model || what} again (${withWhat(ctxT, effort)}): about 20 seconds. Settings → Local models → Strata shows how far it is.`,
        };
      },
    };
  },
};

const ollamaStart: OwnTool = {
  name: "ollama_start",
  label: ["Start Ollama", "Starting Ollama", "Started Ollama"],
  kinds: ["chat", "code", "talk"],
  risk: "changes the computer",
  description:
    "Starts Ollama, the program, hidden in the background, when it's installed and not running. It loads a model into the graphics card only when a chat asks one, and lets go of it by itself after a while. The user is asked first.",
  parameters: { type: "object", properties: {} },
  run: async (): Promise<OwnResult | Proposal> => {
    if (await reach.ollamaLoaded()) return { text: "Ollama is running already." };
    return {
      ask: "Start Ollama (hidden, in the background)? It loads a model into the graphics card only when a chat asks one.",
      go: async () => {
        const r = await reach.route("POST", "/api/ollama/start", {});
        if (r.status >= 300) throw new Refused(`Ollama didn't start: ${r.body?.error || `status ${r.status}`}`);
        return { text: "Ollama is running." };
      },
    };
  },
};

export const modelTools: OwnTool[] = [list, switchChat, start, stop, restart, ollamaStart];
