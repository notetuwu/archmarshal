// How much of each connected AI is left (Settings → AI models → Usage and limits): the Claude plan's limits as
// Claude Code reports them, a Gemini key's exact limits per model (read from its Google Cloud project, with the
// Google account connected for that), and an OpenRouter key's credit. The Gemini part is the trip planner's
// (its server/ai/gemini-quotas.ts), moved here. Models on this computer have no limits.
// Parts: gemini.ts, openrouter.ts; Claude's come from claude.ts.
import { findModel } from "../ai";
import { type PlanUsage, claudePlanUsage, findClaude, planNotice } from "../claude";
import { readSettings } from "../store";
import { quotaDay } from "../usage";
import { type GeminiView, geminiNow, geminiProject } from "./gemini";
import { openrouter } from "./openrouter";

export interface Limits {
  /** Claude Code: null when it isn't on this computer; `usage` null when its limits can't be read (not signed in, or
   *  signed in with an API key, which has no plan). */
  claude: { usage: PlanUsage | null } | null;
  /** With a Gemini key saved. */
  gemini: (GeminiView & { project: string }) | null;
  /** With an OpenRouter key saved. */
  openrouter: Awaited<ReturnType<typeof openrouter>> | null;
  /** The services whose limits can't be read with a key (their own pages say). */
  unknown: ("anthropic" | "openai")[];
}

/** GET /api/limits (?fresh=1 reads Gemini's again rather than what was read in the last ten minutes). */
export async function limits(fresh = false): Promise<Limits> {
  const keys = readSettings().ai.keys;
  const [claude, g, o] = await Promise.all([
    findClaude() ? claudePlanUsage().then((usage) => ({ usage })) : null,
    keys.gemini ? geminiNow(fresh) : null,
    keys.openrouter ? openrouter(keys.openrouter) : null,
  ]);
  return {
    claude,
    gemini: g ? { ...g, project: geminiProject() } : null,
    openrouter: o,
    unknown: (["anthropic", "openai"] as const).filter((id) => keys[id]),
  };
}

/** A warning for the chat's message box while the picked model's usage is critical: a limit or credit nearly (from
 *  80%) or fully used. null: nothing to say, or nothing known. (As in the trip planner's chats.) */
export async function usageNotice(
  modelId: string,
): Promise<{ level: "warn" | "out"; text: string; resetsAt?: number; url?: string } | null> {
  const found = findModel(modelId);
  if (!found) return null;
  const { provider, model } = found;
  if (provider.kind === "claude") {
    const u = await claudePlanUsage();
    return u ? planNotice(u, model) : null;
  }
  if (provider.cloud === "gemini") {
    const m = (await geminiNow(false)).limits?.models.find((x) => x.model === model);
    if (!m || typeof m.perDay !== "number" || m.perDay <= 0) return null;
    const share = m.used / m.perDay,
      url = "https://aistudio.google.com/usage";
    if (share < 0.8) return null;
    return {
      level: share >= 1 ? "out" : "warn",
      text:
        share >= 1
          ? `${model} has used its ${m.perDay.toLocaleString()} requests for today`
          : `${m.used.toLocaleString()} of ${model}'s ${m.perDay.toLocaleString()} requests for today are used`,
      resetsAt: quotaDay().resetAt,
      url,
    };
  }
  if (provider.cloud === "openrouter" && provider.apiKey) {
    const o = await openrouter(provider.apiKey);
    if ("note" in o || !o.cap || o.used / o.cap < 0.8) return null;
    const left = Math.max(0, o.cap - o.used).toLocaleString("en", { style: "currency", currency: "USD" });
    return {
      level: o.used >= o.cap ? "out" : "warn",
      text:
        o.used >= o.cap
          ? "Your OpenRouter key's credit is used up"
          : `Your OpenRouter key has ${left} of its credit left`,
      url: "https://openrouter.ai/settings/credits",
    };
  }
  return null;
}
