// The model a chat answers with now, and the model a model means (also for settings' model_default).
import type { ModelInfo } from "../../../shared/types";
import { readChat } from "../../store";
import { reach } from "../reach";
import { Refused } from "../where";
import { text } from "./helpers";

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
