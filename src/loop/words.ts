// A loop in words: whether it's at work or open, its round, how much of the list is met, how it's going, how long it
// worked, its line in the overview and what the chat it's in is doing. Made where it's shown, in the language shown.
import i18n from "i18next";
import type { LoopState, LoopStatus } from "../../shared/loop";
import type { ChatRun } from "../../shared/projects";

/** At work by itself (nothing is wanted of the person). */
const BUSY: LoopStatus[] = ["planning", "building", "checking", "judging", "holding"];
export const loopBusy = (l?: LoopState) => !!l && BUSY.includes(l.status);
/** Not over: at work, waiting for an OK, or paused. */
export const loopOpen = (l?: LoopState) => !!l && (loopBusy(l) || l.status === "waiting" || l.status === "paused");
/** The round it's on (0 before the first). */
export const roundOf = (l: LoopState) => l.rounds.reduce((n, r) => Math.max(n, r.n), 0);
/** How much of the list is met (what was dropped doesn't count). */
export const metOf = (l: LoopState) => {
  const items = l.items.filter((i) => i.state !== "dropped");
  return { done: items.filter((i) => i.state === "done").length, of: items.length };
};
const lower = (s: string) => (s ? s[0].toLowerCase() + s.slice(1) : s);
/** How it's going, in a few words; `why` (the rest of the sentence, when there is one: the server's, in English) apart,
 *  so it can be cut. Made where it's shown, in the language shown. */
export function loopWords(l: LoopState): { words: string; why: string } {
  const why = (l.why || "").trim().replace(/\.$/, "");
  switch (l.status) {
    case "planning":
      return { words: i18n.t("projects:loop.status.planning"), why: "" };
    case "building":
      return { words: i18n.t("projects:loop.status.building"), why: "" };
    case "checking":
      return { words: i18n.t("projects:loop.status.checking"), why: "" };
    case "judging":
      return { words: i18n.t("projects:loop.status.judging"), why: "" };
    // (The server's own words may start the same way: said once.)
    case "waiting":
      return {
        words: i18n.t("projects:loop.status.waiting"),
        why: why.replace(/^waiting for (your|the person's) ok\s*[:,.]?\s*/i, ""),
      };
    case "holding":
      return { words: i18n.t("projects:loop.status.holding"), why: lower(why) || i18n.t("projects:loop.holdingWhy") };
    case "paused":
      return { words: i18n.t("projects:loop.status.paused"), why: "" };
    case "done":
      return { words: i18n.t("projects:loop.status.done"), why: "" };
    // (Stopped by itself because nothing was left to do: a good end, to be looked at.)
    case "stopped":
      return l.likelyDone
        ? { words: i18n.t("projects:loop.status.likelyDone"), why: i18n.t("projects:loop.likelyWhy") }
        : { words: i18n.t("projects:loop.status.stopped"), why: lower(why) };
    case "failed":
      return { words: i18n.t("projects:loop.status.failed"), why: lower(why) };
  }
}
/** It stopped by itself looking finished (the last rounds changed almost nothing): told as a good end. */
export const loopLikely = (l?: LoopState) => !!l && l.status === "stopped" && !!l.likelyDone;
/** The window is told this with a chat's id when its loop's strip can't find the step that waits ("Show it"): the
 *  chat's view then looks at its turn anew (ChatView.tsx). */
export const CATCH_UP = "portal-loop-catch-up";
/** "42 min", "1 h 20 min". */
export const worked = (min: number) => {
  const m = Math.max(0, Math.round(min));
  return m < 60
    ? i18n.t("projects:loop.minutes", { count: m })
    : m % 60
      ? i18n.t("projects:loop.hoursMinutes", { h: Math.floor(m / 60), m: m % 60 })
      : i18n.t("projects:loop.hours", { count: m / 60 });
};
/** A chat's line in the project's overview: "Keep going · Round 3 of 12 · 5 of 9 done". */
export function loopLine(l: LoopState) {
  const { words, why } = loopWords(l),
    n = roundOf(l),
    met = metOf(l);
  const how =
    l.status === "building"
      ? ""
      : why && l.status !== "waiting"
        ? i18n.t("projects:loop.statusWhy", { status: words, why })
        : words;
  return [
    i18n.t("projects:loop.name"),
    how,
    n ? i18n.t("projects:loop.round", { n, max: l.maxRounds }) : "",
    met.of ? i18n.t("projects:loop.met", { done: met.done, of: met.of }) : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
/** What a chat is doing, its loop counted in: a loop between two turns is still at work, and one that waits for an OK
 *  waits for the person. (The marks in the left bar, the tabs and the overview are drawn from this.) */
export function loopRun(chatId: string, run?: ChatRun, l?: LoopState): ChatRun | undefined {
  if (!l) return run;
  if (l.status === "waiting")
    return {
      ...(run || { chatId, since: l.startedAt }),
      state: "waiting",
      doing:
        run?.state === "waiting" && run.doing
          ? run.doing
          : l.why
            ? i18n.t("projects:loop.waitingDoingWhy", { why: l.why })
            : i18n.t("projects:loop.waitingDoing"),
    };
  if (loopBusy(l) && run?.state !== "working" && run?.state !== "waiting")
    return { ...(run || { chatId, since: l.startedAt }), state: "working", doing: loopLine(l) };
  return run;
}
/** A round's message in the conversation, as the loop wrote it (not the person, not another chat). */
export const roundTitle = (from?: { chatId: string; title: string }) =>
  from && !from.chatId && /^Keep going\b/i.test(from.title)
    ? from.title.replace(/^Keep going\s*[·:\-–]?\s*/i, "").trim() || "Keep going"
    : "";
