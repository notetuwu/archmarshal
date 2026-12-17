// A turn's course: what fills the context counted again while it works, a mode change followed, its end when
// nothing waits any more, and what's settled when it's over (finish).
import type { CodeAllow } from "../../../../shared/code";
import { forgetPlanUsage } from "../../../claude/usage";
import { askers, keyOf, modes, waiting } from "../asking";
import { contextOf } from "../context";
import { killTree } from "../processes";
import type { Turn } from "./state";
import { control, show } from "./talk";

/** What fills the context, counted again while the turn works (after a step or an answer, every few seconds at
 *  most), so the parts keep up with the total instead of waiting for the turn's end. A harness that doesn't answer
 *  while it works isn't asked a third time. */
export const recount = (t: Turn) => {
  if (t.counting || t.misses >= 2 || t.idle || t.closing || t.settled || !t.r.chat.code?.context) return;
  // (Too soon after the last: once more when the wait is over, so what came last is counted too.)
  const wait = t.countedAt + 2500 - Date.now();
  if (wait > 0) {
    t.again ||= setTimeout(() => {
      t.again = undefined;
      recount(t);
    }, wait);
    return;
  }
  t.counting = true;
  t.countedAt = Date.now();
  void control(t, { subtype: "get_context_usage" }, 10_000).then((u) => {
    t.counting = false;
    const c = contextOf(u);
    if (!c) {
      if (!t.settled && !t.idle) t.misses++;
      return;
    }
    t.misses = 0;
    // (The turn ended meanwhile: its own count, asked after this one, is the one that stays.)
    if (!t.r.chat.code || t.settled || t.idle) return;
    t.r.chat.code.context = c;
    t.lastUsed = c.used;
    t.r.send({ type: "context", context: c });
  });
};

/** The mode changed while the turn works (POST /api/code/mode): kept with the chat, and followed from the next step
 *  on where that can be done (between asking, auto and bypass; plan mode and Keep going were set up as the turn
 *  started, so those apply from the next message). */
export const remode = (t: Turn, a: CodeAllow) => {
  if (t.settled) return;
  const plain = (x: CodeAllow) => x === "ask" || x === "edits" || x === "all";
  if (plain(a) && plain(t.r.allow) && a !== t.r.allow) {
    t.r.allow = a;
    // (Bypass is decided here, for every step it asks about; the other two are the harness's own modes.)
    if (a !== "all")
      void control(t, {
        subtype: "set_permission_mode",
        mode: a === "edits" ? (t.first ? "auto" : "acceptEdits") : "default",
      });
  }
  if (t.r.chat.code && t.r.chat.code.allow !== "loop") {
    t.r.chat.code.allow = a;
    t.r.save();
  }
};

/** The turn is through and nothing waits: the input is closed so the harness ends (and it's ended if it doesn't). */
export const end = (t: Turn) => {
  if (t.closing) return;
  t.closing = true;
  t.r.inbox?.close();
  try {
    t.child.stdin.end();
  } catch {
    /* gone */
  }
  t.endTimer = setTimeout(() => killTree(t.child), 10_000);
};

/** Steps that were cut off (by "send now"): they got no result, or one that says the person didn't want it. */
export const cutOff = (t: Turn) => {
  for (const st of t.steps.values())
    if (st.status === "running" || st.status === "asking") {
      st.status = "error";
      st.note = "Stopped";
      show(t, st);
    }
};

export const finish = (t: Turn, err?: Error) => {
  if (t.settled) return;
  t.settled = true;
  forgetPlanUsage(); // (The turn used some of the plan: the usage is asked again next time.)
  t.r.inbox?.close();
  for (const answer of [...t.asks.values()]) answer(null);
  clearTimeout(t.endTimer);
  clearTimeout(t.again);
  clearTimeout(t.bgQuiet);
  clearInterval(t.rateTimer);
  t.forget();
  if (modes.get(t.r.chat.id) === t.remode) modes.delete(t.r.chat.id);
  if (askers.get(t.r.chat.id) === t.askOwn) askers.delete(t.r.chat.id);
  if (t.stop) t.r.signal.removeEventListener("abort", t.stop);
  for (const id of t.asked) waiting.get(keyOf(t.r.chat.id, id))?.(null);
  // Whatever didn't get its result: stopped, or left behind by a harness that ended early.
  for (const s of t.steps.values())
    if (s.status === "running" || s.status === "asking") {
      s.status = "error";
      s.note = t.r.signal.aborted ? "Stopped" : "Didn't finish";
      show(t, s);
    }
  if (err) t.reject(err);
  else t.resolve();
};
