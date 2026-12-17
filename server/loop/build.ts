// Build: the builder's turn of a round, an ordinary run of the chat told the goal, the list and what was found.
import type { LoopRound } from "../../shared/loop";
import { git } from "../projects";
import { runDone, runStates, startRun, stopRun } from "../runs";
import { readChat } from "../store";
import { cutTo, Stopped, type Entry } from "./base";
import { listening } from "./command";
import { attempts } from "./model";
import { doing, note, openItem, placeOf, save, set, tally } from "./state";
import { isStrata, strataGate, strataWatch } from "./strata-gate";
import { listText } from "./tools";

// ---- Build ---------------------------------------------------------------------------------------------------------------

/** The round's message to the builder. Its start is the same every round (the goal, how to work); what changes comes
 *  after: the list as it stands, the last checks, the judge's findings, the person's notes. */
function roundMessage(e: Entry, r: LoopRound, again: string): string {
  const L = e.loop,
    m = e.mine,
    left = Math.max(1, Math.round(L.maxMinutes - L.workedMinutes));
  const last = L.rounds.findLast((x) => x !== r && x.checks?.length),
    verdict = L.rounds.findLast((x) => x.verdict)?.verdict,
    judged = L.rounds.findLast((x) => x.verdict)?.n;
  const bad = (last?.checks || []).filter((c) => !c.ok),
    good = (last?.checks || []).filter((c) => c.ok);
  return [
    `You are building this by yourself, in rounds, until it is complete. Nobody is there to answer questions. The goal:\n\n${L.goal.trim()}`,
    // (How to work in a loop is said once, in the harness's own instructions: here only what this round is about.)
    "Each round: pick the open items of the checklist below that matter most, build them properly, look at the result, and end with one or two sentences on what you did.",
    `Round ${r.n} of ${L.maxRounds}, about ${left} minute${left === 1 ? "" : "s"} of work left. The checklist:\n${listText(e)}`,
    ...(bad.length || good.length
      ? [
          `The checks after round ${last!.n}: ${[...bad.map((c) => `${c.name} FAILED${c.detail ? ` (${cutTo(c.detail, 400)})` : ""}`), ...(good.length ? [`passed: ${good.map((c) => c.name).join(", ")}`] : [])].join("; ")}`,
        ]
      : []),
    ...(verdict?.missing.length
      ? [
          `The judge after round ${judged}, most important first:\n${verdict.missing
            .slice(0, 6)
            .map((x, i) => `${i + 1}. ${cutTo(x, 320)}`)
            .join("\n")}`,
        ]
      : []),
    ...(m.says.length ? [`From the person, since the last round:\n${m.says.map((s) => `- ${s}`).join("\n")}`] : []),
    ...(m.nudge?.round === r.n
      ? [
          `IMPORTANT: ${m.nudge.why} What you were doing isn't getting anywhere, so change your approach this round: read the open items and the findings above again, find out why your last attempts changed nothing (run it, look at it, read the errors), and go at it another way. If an item can't be met at all, say exactly why with loop_note.`,
        ]
      : []),
    ...(again ? [`(${again})`] : []),
  ].join("\n\n");
}

/** The builder's turn of a round: an ordinary run of the chat, waited for. */
export async function build(e: Entry, r: LoopRound) {
  const L = e.loop,
    m = e.mine,
    signal = e.ctrl!.signal;
  const folder = placeOf(e);
  m.head = (await git(folder, ["rev-parse", "HEAD"])).out.trim();
  e.portsBefore = await listening();
  let again = e.cut
    ? "The server was restarted in the middle of this round, so here it is again. What you already wrote is still in the folder: look, and go on from there."
    : "";
  e.cut = false;
  await attempts(
    e,
    "The builder's model",
    async () => {
      await strataGate(e, m.model);
      // (A turn of the chat's own, a message the person sent it: let through first.)
      await runDone(e.chatId, signal);
      if (signal.aborted) throw new Stopped();
      set(e, "building");
      const wants = L.rounds.findLast((x) => x.verdict)?.verdict?.missing[0],
        open = openItem(e);
      doing(
        e,
        r.n > 1 && wants
          ? `Round ${r.n}: building. The judge wants: ${cutTo(wants, 140)}`
          : `Round ${r.n}: building${open ? ` (open: ${open})` : ""}`,
      );
      const from = Date.now(),
        says = m.says.length;
      await startRun({
        chatId: e.chatId,
        text: roundMessage(e, r, again),
        images: r.n === 1 && m.images?.length ? m.images : [],
        model: m.model,
        tools: true,
        code: { folder, allow: "loop" },
        from: { chatId: "", title: `Keep going · round ${r.n}` },
      });
      m.says.splice(0, says);
      delete m.images;
      save(e);
      const strata = isStrata(m.model) ? strataWatch(e, r) : null;
      let n = 0;
      const watch = setInterval(() => {
        const run = runStates().find((x) => x.chatId === e.chatId);
        // A step wants the person's OK: the loop waits with it, and the minutes don't count.
        // (`why` is what it waits for, the step itself: the status says that it waits.)
        if (run?.state === "waiting")
          set(e, "waiting", (run.doing || "").replace(/^Waiting for your OK:\s*/, "") || "A step wants your OK.");
        else if (run?.state === "working" && L.status === "waiting") set(e, "building");
        tally(e);
        if (L.workedMinutes >= L.maxMinutes && !e.timeUp) {
          e.timeUp = true;
          stopRun(e.chatId);
        }
        if (++n % 15 === 0) save(e);
        if (strata && n % 2 === 0) void strata();
      }, 2000);
      try {
        await runDone(e.chatId, signal);
      } finally {
        clearInterval(watch);
      }
      if (signal.aborted) throw new Stopped();
      if (L.status === "waiting") set(e, "building");
      if (e.timeUp) return;
      const run = runStates().find((x) => x.chatId === e.chatId),
        answer = readChat(e.chatId)?.messages.findLast((x) => x.role === "assistant" && x.at >= from - 1000);
      if (run?.state === "error") throw new Error(run.doing || "the turn failed");
      if (!answer?.parts?.some((p) => (p.type === "text" && p.text.trim()) || p.type === "code"))
        throw new Error("it returned nothing");
    },
    (n, why) => {
      note(r, `the builder's turn failed (${why})${n < 3 ? ", tried again" : ""}`);
      again = `Your last turn of this round ended early (${why}). What you already wrote is still in the folder: look, and go on from there.`;
      save(e);
    },
  );
}
