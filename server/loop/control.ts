// What the person does to a loop that runs: changes its list and limits, stops it, resumes it.
import type { LoopItem } from "../../shared/loop";
import { runDone, stopRun } from "../runs";
import { ACTIVE, cutTo, type Entry } from "./base";
import { settings } from "./begin";
import { commit } from "./commit";
import { start } from "./drive";
import { note, placeOf, save, set, tally } from "./state";

/** PATCH: the person's changes to the list and the limits. The items sent are changed or added (one without an id
 *  that's on the list is new, and the person's own); the others stay as they are. */
export function change(e: Entry, b: any): string {
  const L = e.loop,
    wrong = settings(b, L);
  if (wrong) return wrong;
  if (b?.items !== undefined) {
    if (!Array.isArray(b.items) || b.items.length > 60) return "The list is up to 60 items.";
    for (const x of b.items) {
      const text = cutTo(String(x?.text || ""), 500),
        state: LoopItem["state"] | undefined =
          x?.state === "open" || x?.state === "done" || x?.state === "dropped" ? x.state : undefined;
      const had = L.items.find((i) => i.id === x?.id);
      if (!had) {
        if (!text || state === "dropped") continue;
        if (L.items.length >= 60) return "The list is up to 60 items.";
        let k = 1;
        while (L.items.some((i) => i.id === `p${k}`)) k++;
        L.items.push({ id: `p${k}`, text, state: state || "open", own: true, by: "person" });
      } else if (state === "dropped" && had.own) L.items.splice(L.items.indexOf(had), 1);
      else {
        if ((!text || text === had.text) && (!state || state === had.state)) continue;
        if (text && text !== had.text) {
          had.text = text;
          if (!state && had.state === "done") had.state = "open";
        }
        if (state && state !== had.state) {
          had.state = state;
          if (state === "open") delete had.evidence;
          else had.evidence = state === "done" ? "Ticked by the person." : "Taken off the list by the person.";
        }
        had.by = "person";
        delete e.mine.claims[had.id];
      }
      e.mine.edited = true;
    }
  }
  save(e);
  return "";
}

/** Stop: the turn that runs is ended, what it wrote so far is committed, and the loop is "stopped". */
export async function stop(e: Entry) {
  const L = e.loop,
    r = L.rounds.at(-1);
  if (!ACTIVE.includes(L.status) && L.status !== "paused") return;
  const was = e.driving;
  e.ctrl?.abort();
  stopRun(e.chatId);
  set(e, "stopped", "You stopped it.");
  if (r && !r.endedAt) {
    if (was) await runDone(e.chatId, AbortSignal.timeout(15_000));
    try {
      if (e.mine.phase !== "judge") await commit(e, r, placeOf(e));
    } catch {
      /* its copy is gone */
    }
    note(r, "stopped");
    r.endedAt = Date.now();
    delete e.mine.phase;
    save(e);
  }
}

/** Resume: a paused loop goes on; one that stopped on a limit or failed is taken up again, with more rounds and
 *  minutes when it had used its own (as many as asked, else a few). A string: why not. */
export function resume(e: Entry, b: any): string {
  const L = e.loop,
    m = e.mine;
  if (L.pausing) {
    delete L.pausing;
    save(e);
    return "";
  }
  if (ACTIVE.includes(L.status))
    return e.driving || start(e) ? "" : "Another Archmarshal on this computer is running this loop.";
  if (L.status === "done" && !L.items.some((i) => i.state === "open"))
    return "It is done: everything on its list is met. Add what's missing to the list to send it on.";
  const wrong = settings({ maxRounds: b?.maxRounds, maxMinutes: b?.maxMinutes }, L);
  if (wrong) return wrong;
  tally(e);
  if (L.rounds.filter((r) => r.endedAt).length >= L.maxRounds) L.maxRounds = L.rounds.length + 3;
  if (L.workedMinutes >= L.maxMinutes) L.maxMinutes = Math.ceil(L.workedMinutes) + 30;
  delete m.stuck;
  delete m.nudge;
  m.opens = [];
  delete m.finished;
  delete m.proof;
  delete L.likelyDone;
  delete e.timeUp;
  delete e.crawl;
  // (It says the step it goes on with; the driver, started after, says what it's really at a moment later.)
  const r = L.rounds.at(-1),
    open = r && !r.endedAt,
    was = { status: L.status, why: L.why };
  set(
    e,
    !L.items.some((i) => !i.own)
      ? "planning"
      : open && m.phase === "check"
        ? "checking"
        : open && m.phase === "judge"
          ? "judging"
          : "building",
  );
  if (start(e)) return "";
  set(e, was.status, was.why);
  return "Another Archmarshal on this computer is running this loop.";
}
