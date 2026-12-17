// What a turn in conversation mode carries, read from a request's body.
import { mannerOf, type MannerTurn } from "../../shared/manner";

/** What a turn in conversation mode carries: the work model the tasks are run by, for a turn that is news about a
 *  task (not the person speaking) that task, the manner it's spoken in (shared/manner.ts; none: Plain), and whether
 *  the model thinks before it answers (false: it's told not to, and its thinking is left out of the chat). */
export interface TalkTurn {
  work: string;
  news?: string;
  manner?: MannerTurn;
  think?: boolean;
  /** How much of the conversation it keeps in mind, in tokens, before the older part is summed up (unset: as in any chat). */ most?: number;
  /** Only talking (the Agent switch off): no tools, no tasks. */ just?: boolean;
}

/** The conversation part of a request's body, checked. */
export function talkOf(b: any): TalkTurn | undefined {
  const t = b?.talk;
  if (!t || typeof t.work !== "string") return undefined;
  const manner = mannerOf(t.manner);
  return {
    work: t.work.slice(0, 200),
    ...(typeof t.news === "string" && /^[\w-]{1,80}$/.test(t.news) ? { news: t.news } : {}),
    ...(manner ? { manner } : {}),
    ...(typeof t.think === "boolean" ? { think: t.think } : {}),
    ...(b.tools === false ? { just: true } : {}),
    ...(Number(t.most) > 0 ? { most: Math.max(4000, Math.min(200_000, Math.round(Number(t.most)))) } : {}),
  };
}
