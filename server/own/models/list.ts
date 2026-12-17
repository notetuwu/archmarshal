// Which models there are and what each is doing (models_list).
import type { ContextUse, ModelInfo } from "../../../shared/types";
import { readChat, readSettings } from "../../store";
import { reach } from "../reach";
import type { OwnTool } from "../tools";
import { strataNow, withWhat, onStrata, saidChats } from "./strata-state";
import { chatModel } from "./pick";
import { n, kTokens, gb } from "./helpers";

export const list: OwnTool = {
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
        const { contextUse } = await import("../../chat");
        const { findModel } = await import("../../ai");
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
