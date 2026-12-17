// Deep research's shared pieces: how many pages are read, what a run is given, and helpers for addresses, running a
// few at a time and the searches a model named.
import type { Chat, ChatEvent, Part, Provider } from "../../shared/types";

/** Pages read in the first round and in the follow-up round, and how many of them may be from one site. */
export const FIRST = 10,
  MORE = 6,
  PER_SITE = 3;
/** Can't be read as a page of text: video and social sites, documents. */
export const UNREADABLE =
  /(^|\.)(youtube\.com|youtu\.be|x\.com|twitter\.com|facebook\.com|instagram\.com|tiktok\.com|linkedin\.com|pinterest\.[a-z.]+)$/i;

export interface Found {
  provider: Provider;
  model: string;
}
export interface Run {
  chat: Chat;
  question: string;
  found: Found;
  signal: AbortSignal;
  send: (ev: ChatEvent) => void;
  save: () => void;
  /** Where the research part goes (the answer's parts), and how the report's text and thinking are added to it. */
  parts: Part[];
  grow: (type: "text" | "thinking", delta: string) => void;
  /** For a chat in code mode (code/mcp.ts): what its model found out about the project; it gets the notes and writes the
   *  answer itself, in its own session. */
  project?: string;
}

/** The same page under slightly different addresses counts once. */
export function key(url: string) {
  try {
    const u = new URL(url);
    for (const p of [...u.searchParams.keys()])
      if (/^(utm_|fbclid|gclid|ref$|ref_src$)/i.test(p)) u.searchParams.delete(p);
    return `${u.hostname.replace(/^www\./, "").toLowerCase()}${u.pathname.replace(/\/+$/, "")}${u.search}`;
  } catch {
    return url;
  }
}

/** Runs `fn` over the items, a few at a time. */
export async function pool<T>(items: T[], size: number, fn: (item: T) => Promise<void>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) await fn(items[next++]);
    }),
  );
}

/** The searches a model named: as JSON ({"queries": […]}), or failing that one per line. */
export function queriesIn(said: string, max: number): { queries: string[]; recent: boolean } {
  const textOnly = said.replace(/<think>[\s\S]*?<\/think>/gi, "");
  let list: unknown[] = [],
    recent = false;
  try {
    const j = JSON.parse(textOnly.match(/\{[\s\S]*\}/)?.[0] || "");
    if (Array.isArray(j.queries)) list = j.queries;
    recent = j.recent === true;
  } catch {
    list = /\{/.test(textOnly) ? [] : textOnly.split("\n").map((l) => l.replace(/^[\s\-*•\d.)"'`]+|["'`,\s]+$/g, ""));
  }
  const queries = [
    ...new Set(
      list
        .filter((q): q is string => typeof q === "string")
        .map((q) => q.replace(/\s+/g, " ").trim())
        .filter((q) => q.length >= 3 && q.length <= 200),
    ),
  ].slice(0, max);
  return { queries, recent };
}
