// How fast the model writes and what it's at, said to the page once a second while a turn works; and, for Strata,
// when one request gets nowhere.
import { readSettings } from "../../../store";
import type { Turn } from "./state";

/** What Strata says it's at, in the status line's words ("" when it's only thinking or writing text, which the page
 *  already shows). Reading a long conversation in is the slow part of a step: it says how far it got. */
export function phaseWords(live: any): string {
  if (!live || live.state === "idle") return "";
  const phase = String(live.phase || "");
  const tool = /tool call: *(\w+)/i.exec(phase)?.[1];
  if (tool) return `Writing a ${tool} call`;
  if (
    /prefill|prompt|read/i.test(phase) ||
    (live.prompt_read != null && live.prompt_total && live.prompt_read < live.prompt_total)
  ) {
    const done = Number(live.prompt_read),
      all = Number(live.prompt_total);
    return all > 0 && done >= 0
      ? `Reading the conversation (${Math.round((done / all) * 100)}%)`
      : "Reading the conversation";
  }
  return "";
}

/** Says, once a second, how fast it writes and what it is at (the timer, for finish to stop). */
export function startRate(t: Turn): NodeJS.Timeout {
  const { r, how } = t;
  // How fast it writes, said once a second while it does: Strata's own count when it's Strata, else what streamed in
  // (about four characters a token).
  // Between two requests to the model (a step runs) the last speed stays: it says how fast the model is, not that it
  // has stopped. A request that was over before it could be watched still counts, by what Strata measured of it.
  let lastRate = -1,
    lastDoing = "",
    lastSlow = "",
    progress = -1,
    stillFor = 0,
    lastElapsed = 0,
    lastRequest: string | null = null;
  return setInterval(async () => {
    let tokS = t.chars >= 40 ? Math.round(t.chars / 4) : 0,
      doing = "",
      slow = "";
    t.chars = 0;
    if (how === "strata") {
      const m: any = await fetch(`${readSettings().ai.strataUrl}/metrics`, { signal: AbortSignal.timeout(800) }).then(
        (x) => x.json(),
        () => null,
      );
      const live = m?.live,
        req = Array.isArray(m?.requests) ? m.requests[0] : null;
      tokS = 0;
      doing = phaseWords(live);
      // Stuck: one request gets nowhere. Slow is not stuck (slow shows as the speed beside the time), and neither is
      // thinking, or a row of short requests with steps between them: the hint comes only when what it has read and
      // written for the request it is on hasn't changed for 60 s on end, or when it has been on one request for
      // 4 minutes without saying how far it is. A restart lays it out anew.
      const busy = live && live.state !== "idle",
        got = (Number(live?.prompt_read) || 0) + (Number(live?.generated) || 0),
        elapsed = Number(live?.elapsed_s) || 0;
      // (While it reads, Strata doesn't always say how far it got: then only the 4 minutes count.)
      const seen = live?.prompt_read != null || Number(live?.generated) > 0;
      // (Another request, known by its clock starting again or its counts differing: the wait starts again with it.
      // Counting on from the request before made a turn of many short steps look stuck.)
      if (!busy || elapsed < lastElapsed || got !== progress) {
        progress = busy ? got : -1;
        stillFor = 0;
      } else if (seen) stillFor++;
      lastElapsed = busy ? elapsed : 0;
      const silent = busy && !seen && elapsed > 240;
      if (stillFor >= 60 || silent)
        slow =
          live.state === "reading" || !(Number(live.generated) > 0)
            ? `It has been reading the conversation for ${Math.round(Number(live.elapsed_s) || 0)} s without getting further.`
            : `It hasn't written a word for ${stillFor} s.`;
      if (live && live.state !== "idle" && Number(live.generated) >= 16 && Number(live.tok_s) > 0)
        tokS = Math.round(Number(live.tok_s));
      else if (req?.id && lastRequest !== null && req.id !== lastRequest && Number(req.output_tokens) >= 16)
        tokS = Math.round(Number(req.decode_tok_s) || 0);
      lastRequest = req?.id || "";
    }
    if (t.settled) return;
    // (Its turn is through, and it waits for what runs in the background.)
    if (t.idle && t.bg.length)
      doing =
        t.bg.length === 1 ? `In the background: ${t.bg[0].description}` : `${t.bg.length} tasks in the background`;
    if ((tokS > 0 && tokS !== lastRate) || doing !== lastDoing || slow !== lastSlow) {
      if (tokS > 0) lastRate = tokS;
      lastDoing = doing;
      lastSlow = slow;
      r.send({ type: "rate", tokS: lastRate > 0 ? lastRate : 0, doing, ...(slow ? { slow } : {}) });
    }
  }, 1000);
}
