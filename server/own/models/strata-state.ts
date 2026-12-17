// Strata as its tools need it: the chats working with its model (and the guard for them), how it stands, and the
// context size and thinking a model says.
import { readChat } from "../../store";
import { reach } from "../reach";
import type { OwnContext } from "../tools";
import { Refused } from "../where";
import { yes, text, THINKING, kTokens } from "./helpers";

/** The chats at work with a Strata model right now (a turn whose model isn't known counts: it may be one). */
export function onStrata(): { id: string; title: string }[] {
  return reach
    .runs()
    .filter((r) => (r.state === "working" || r.state === "waiting") && (!r.model || r.model.startsWith("strata::")))
    .map((r) => ({ id: r.chatId, title: readChat(r.chatId)?.title || "a chat" }));
}
export const saidChats = (list: { id: string; title: string }[], me: string) =>
  list.map((c) => (c.id === me ? "this very chat" : `"${c.title}"`)).join(", ");
/** Refused while chats work with Strata's model, unless the user's words said to go ahead. */
export function guardBusy(a: Record<string, unknown>, ctx: OwnContext, doing: string): string {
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
export async function strataNow(): Promise<StrataNow> {
  const r = await reach.route("GET", "/api/strata/now");
  if (r.status !== 200 || !r.body) throw new Refused("Strata's state couldn't be read.");
  return r.body as StrataNow;
}
/** Strata is here and started from this computer; else why not. */
export function managed(now: StrataNow) {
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
export function contextOf(v: unknown): number | undefined {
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
export function thinkingOf(v: unknown): string | undefined {
  const s = text(v, 20).toLowerCase();
  if (!s) return undefined;
  const hit = Object.entries(THINKING).find(
    ([k, label]) => k === s || label.toLowerCase() === s || (k === "xhigh" && s === "most"),
  );
  if (!hit) throw new Refused(`Strata's thinking is one of Off, Low, High or Most, not "${text(v, 20)}".`);
  return hit[0];
}
export const withWhat = (ctxT: number, effort: string) =>
  `context ${kTokens(ctxT)}, thinking ${THINKING[effort] || effort}`;
