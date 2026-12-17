// The loop itself: its driver goes round after round (build, check, judge) until it's done, stops or fails; loops that
// were under way when the server stopped are taken up again.
import fs from "node:fs";
import path from "node:path";
import type { LoopRound } from "../../shared/loop";
import { ports } from "../share";
import { allChats, readChat } from "../store";
import { ACTIVE, cutTo, Failed, LOOPS, Stopped, WORKING, type Entry } from "./base";
import { build } from "./build";
import { check } from "./check";
import { judge, judgeDue } from "./judge";
import { lock, unlock } from "./lock";
import { lookBefore } from "./look";
import { plan } from "./plan";
import { entries, entryOf, note, placeOf, save, set, tally } from "./state";

// ---- The loop itself -----------------------------------------------------------------------------------------------------

/** Why it gets nowhere, when it does: two rounds in a row that changed nothing, or three verdicts in a row with the
 *  same items still open. */
function stalled(e: Entry): string {
  const done = e.loop.rounds.filter((x) => x.endedAt),
    last = done.slice(-2),
    opens = e.mine.opens.slice(-3);
  if (last.length === 2 && last.every((x) => !x.commit)) return "The last two rounds changed nothing.";
  if (opens.length === 3 && opens[0] && opens.every((o) => o === opens[0]))
    return "The judge found the same items unmet three times in a row.";
  return "";
}

/** It is only arguing about proof: the round changed next to nothing, every check that counts passes, and for two
 *  verdicts in a row the items still open were open for want of proof, not because something is wrong. */
function arguing(e: Entry, r: LoopRound): boolean {
  const tiny = !r.commit || (r.changed?.added || 0) + (r.changed?.removed || 0) < 10;
  return tiny && (e.mine.proof || 0) >= 2 && !(r.checks || []).some((c) => !c.ok && !c.name.startsWith("look "));
}

/** Why no further round starts, when none does. */
function over(e: Entry): string {
  const L = e.loop,
    open = L.items.filter((i) => i.state === "open").length,
    rest = open ? ` ${open} item${open === 1 ? " is" : "s are"} still open.` : "";
  tally(e);
  if (e.mine.finished) {
    L.likelyDone = true;
    return "It looks finished: the last rounds changed almost nothing and only gathered proof. Review it; resume if something's really missing.";
  }
  if (e.mine.stuck) return e.mine.stuck;
  if (L.rounds.length >= L.maxRounds) return `It used its ${L.maxRounds} round${L.maxRounds === 1 ? "" : "s"}.${rest}`;
  if (L.workedMinutes >= L.maxMinutes)
    return `It used its ${L.maxMinutes} minute${L.maxMinutes === 1 ? "" : "s"} of work.${rest}`;
  return "";
}

/** Pause was asked: here is where it takes effect (the driver ends; resume starts one that goes on from here). */
function pauseHere(e: Entry) {
  if (!e.loop.pausing) return;
  delete e.loop.pausing;
  set(e, "paused");
  throw new Stopped();
}

async function drive(e: Entry) {
  const L = e.loop,
    m = e.mine;
  try {
    if (!L.items.some((i) => !i.own)) {
      pauseHere(e);
      set(e, "planning");
      await plan(e);
    }
    if (!L.rounds.length) await lookBefore(e);
    for (;;) {
      let r = L.rounds.at(-1);
      if (!r || r.endedAt) {
        pauseHere(e);
        const why = over(e);
        if (why) return set(e, "stopped", why);
        placeOf(e);
        r = { n: L.rounds.length + 1, startedAt: Date.now() };
        L.rounds.push(r);
        m.phase = "build";
        delete m.saidDone;
        delete e.timeUp;
      } else if (e.cut) note(r, "cut off by a restart of the server, and gone on with");
      if (m.phase !== "check" && m.phase !== "judge") {
        pauseHere(e);
        await build(e, r);
        m.phase = "check";
        save(e);
      }
      e.cut = false;
      if (m.phase === "check") {
        await check(e, r);
        m.phase = "judge";
        save(e);
      }
      if (judgeDue(e, r)) {
        pauseHere(e);
        if (await judge(e, r)) {
          r.endedAt = Date.now();
          delete m.phase;
          return set(e, "done");
        }
      }
      r.endedAt = Date.now();
      delete m.phase;
      // It only argues about proof any more: it looks finished, and the person is to look.
      // (A round that wasn't judged because it brought nothing new counts as one more that only argued.)
      if (!r.verdict && m.proof && !r.commit) m.proof++;
      if (arguing(e, r)) m.finished = true;
      // It gets nowhere: the next round is told to change its approach; when that one gets nowhere either, it stops.
      const why = stalled(e);
      if (!why) delete m.nudge;
      else if (m.nudge?.round === r.n)
        m.stuck = `It got stuck: ${why.replace(/\.$/, "")}, and a round that was told to change its approach didn't help.`;
      else m.nudge = { round: r.n + 1, why };
      save(e);
    }
  } catch (err) {
    if (err instanceof Stopped || e.ctrl?.signal.aborted) return;
    set(
      e,
      "failed",
      err instanceof Failed
        ? err.message
        : `Something went wrong in the loop itself: ${cutTo(String((err as Error)?.message || err), 300)}`,
    );
  }
}

/** Starts the loop's driver, unless it has one (here, or in another server on the same data). False: another has it. */
export function start(e: Entry): boolean {
  if (e.driving) {
    // (One that was told to end and isn't through yet: the new one starts when it is.)
    if (e.ctrl?.signal.aborted)
      void e.over?.then(() => {
        if (ACTIVE.includes(e.loop.status)) start(e);
      });
    return true;
  }
  if (!lock(e)) return false;
  e.driving = true;
  e.ctrl = new AbortController();
  if (WORKING.includes(e.loop.status)) e.workSince = Date.now();
  e.over = drive(e).finally(() => {
    tally(e);
    e.workSince = 0;
    e.driving = false;
    unlock(e);
  });
  return true;
}

/** The loops that were under way when the server stopped are taken up again (once it knows its own port, which the
 *  builder's tools are reached at). */
function takeUp() {
  if (!ports.api) return void setTimeout(takeUp, 500).unref();
  // (What's kept for chats that were deleted meanwhile, their pictures above all, goes.)
  try {
    for (const name of fs.readdirSync(LOOPS))
      if (/^[\w-]{6,40}$/.test(name) && !readChat(name))
        fs.rmSync(path.join(LOOPS, name), { recursive: true, force: true });
  } catch {
    /* none yet */
  }
  for (const chat of allChats()) {
    if (
      !chat.loop ||
      !(ACTIVE.includes(chat.loop.status) || chat.loop.status === "paused") ||
      entries.get(chat.id)?.driving
    )
      continue;
    const e = entryOf(chat.id);
    if (!e || e.loop.status === "paused") continue;
    const r = e.loop.rounds.at(-1);
    e.cut = !!r && !r.endedAt;
    if (start(e))
      console.log(`Keep going: “${chat.title}” is taken up again (${e.loop.status}, round ${e.loop.rounds.length}).`);
  }
}
setTimeout(takeUp, 1500).unref();
