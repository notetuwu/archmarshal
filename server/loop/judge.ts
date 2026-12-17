// Judge: a fresh call that sees only the goal, the list, the checks, the diff and the pictures, never the builder's
// conversation; its verdict sets the list.
import type { LoopRound } from "../../shared/loop";
import { cutTo, type Entry } from "./base";
import { judgeInput } from "./judge-input";
import { ask, attempts, jsonIn } from "./model";
import { doing, note, placeOf, save, set } from "./state";
import { strataGate } from "./strata-gate";

// ---- Judge ---------------------------------------------------------------------------------------------------------------

const JUDGE = `You are an independent reviewer of a piece of software work. You are given the goal, the checklist of what "done" means, the results of automatic checks, everything that was changed (the diff against where the work started), what the browser's tools answered when the result was used in a browser, and screenshots of it. You did not build it and you are not told what its builder thinks.

Look for what is missing or broken, and be fair about it. Trust the checks over your own impression: a failing test, a page that doesn't load or an error in the console outweighs how the code reads. An item is done when something concrete shows it, and the code itself is such a thing: when the diff plainly does what the item says and no check, answer of the browser or screenshot contradicts it, the item is done (name the file). Ask for a screenshot only for what can only be seen, like layout and looks. Don't ask for proof of the same thing twice, and don't ask for more proof of what the code already shows.

An item marked [accepted in an earlier round] stays done. Un-tick it only when this round's changes broke it: then give "done": false and add "broken": "what exactly broke, and what shows it". That it isn't shown again is never a reason.

Observations about how a page looks may have been there before the work began: count them only when the goal is about the look, or when they are said to be new.

Answer with JSON only:
{"items": [{"id": "i1", "done": true, "evidence": "one sentence: what shows it, or what is wrong or missing"}], "missing": ["what is still missing or broken, the most important first, each concrete enough to act on"]}
One entry in "items" for every item of the checklist, no others. "missing" lists only what keeps an item from being met, or a check from passing; it is empty when everything is met.

When you can't decide an item without reading a file as it is now (one the diff doesn't show, or shows cut), add "look": ["path", …] with up to 4 paths from the list of files: you are then asked once more, with those files. Only when it would change your verdict.`;

/** A judge's reason that is about proof, not about the work: nothing is said to be wrong, only not shown. */
const PROOF =
  /\b(no|without|lacks?|missing|needs?|requires?|provide|insufficient) (direct |visual |concrete |further |more |any )*(evidence|proof|screenshot|picture|demonstration|verification|confirmation)|\bnot (been |yet |be )*(shown|demonstrated|verified|confirmed|captured|proven|visible|evidenced|seen)|\b(can'?t|cannot|could not|couldn'?t|unable to) (be )?(see|seen|confirm|confirmed|verify|verified|tell|determine|determined)|\bunverified|\bunconfirmed|\b(isn'?t|wasn'?t|aren'?t|weren'?t|is not|was not) (shown|demonstrated|captured|verified|visible|confirmed)|\bwould (show|confirm|prove)|\bno (screenshot|picture|test|run) (shows|showing|confirms|demonstrates|of)|\btruncated|\bcut off in the diff/i;

/** Whether the judge looks after this round. */
export function judgeDue(e: Entry, r: LoopRound): boolean {
  const L = e.loop,
    m = e.mine;
  if (e.timeUp) return false;
  const at = L.rounds.findLastIndex((x) => x.verdict),
    open = L.items.filter((i) => i.state === "open");
  // (Nothing new since it last looked, neither work nor a look at it in the browser nor a change to the list: it
  // would only say the same again.)
  if (at >= 0 && !m.edited && !m.looked && !L.rounds.slice(at + 1).some((x) => x.commit)) return false;
  return (
    r.n % Math.max(1, L.judgeEvery) === 0 ||
    !!m.saidDone ||
    open.every((i) => m.claims[i.id]) ||
    r.n >= L.maxRounds ||
    m.nudge?.round === r.n
  );
}

/** The judge looks. True: everything on the list is met (and, when another model gives the final verdict, it agrees). */
export async function judge(e: Entry, r: LoopRound): Promise<boolean> {
  const L = e.loop,
    m = e.mine,
    folder = placeOf(e);
  const input = await judgeInput(e, r, folder);
  // (What's measured of a page's looks is for the judge to weigh: alone it doesn't keep the work from being done.)
  const failing = (r.checks || []).filter((c) => !c.ok && !c.name.startsWith("look "));
  const first = L.judge || m.model;
  // (Whether this round changed the work at all: without that, nothing that was met can have broken.)
  const touched = !!r.commit && (r.changed?.added || 0) + (r.changed?.removed || 0) > 0;
  /** One model's verdict, put on the list. Null: its answer couldn't be read. */
  const verdictOf = async (model: string): Promise<boolean | null> => {
    let pictures = input.images;
    const said = await attempts(e, "The judge's model", async (n) => {
      await strataGate(e, model);
      set(e, "judging");
      doing(
        e,
        `Round ${r.n}: ${model === first ? "the judge" : "the judge of the final verdict"} is looking at ${input.images.length ? `${input.images.length} screenshot${input.images.length === 1 ? "" : "s"}, ` : ""}the checks and the changes`,
      );
      // (A model that can't read pictures refuses the request: asked again without them.)
      if (n === 2) pictures = [];
      let more = "",
        out: any = null;
      // (An answer that can't be read is asked for once more; so is one that wants to read files first, with them.)
      for (let k = 0, looked = false; k < 3; k++) {
        const text =
          (pictures.length
            ? input.text
            : input.text.replace(/\d+ screenshots? (is|are) attached[^\n]*/, "No screenshots could be shown to you.")) +
          more;
        out = jsonIn(
          await ask(
            e,
            model,
            [
              { role: "system", content: JUDGE },
              { role: "user", content: text, ...(pictures.length ? { images: pictures } : {}) },
            ],
            15,
          ),
        );
        const files = !looked && Array.isArray(out?.look) && out.look.length ? input.files(out.look) : "";
        if (files) {
          looked = true;
          more = `\n\nThe files you asked to read, as they are now (this is your last look: answer without "look"):\n\n${files}`;
          continue;
        }
        if (Array.isArray(out?.items)) return out;
      }
      return Array.isArray(out?.items) ? out : null;
    });
    if (!said) return null;
    const by = new Map<string, any>(
      said.items.filter((x: any) => x && typeof x.id === "string").map((x: any) => [x.id.trim(), x]),
    );
    for (const item of L.items) {
      // (Not the judge's: what the person ticked or dropped, and what a check shows.)
      if (
        item.state === "dropped" ||
        (item.by === "person" && item.state === "done") ||
        (item.by === "check" && item.state === "done")
      )
        continue;
      const v = by.get(item.id);
      if (!v) continue;
      let evidence = cutTo(String(v.evidence || ""), 400);
      // What the judge once found met stays met, unless a check fails now, or this round changed the work and the
      // judge names what broke. "It isn't shown again" un-ticks nothing.
      if (item.state === "done" && item.by === "judge" && !(v.done === true && evidence)) {
        const broken = cutTo(typeof v.broken === "string" ? v.broken : "", 400);
        if (!failing.length && !(touched && broken && !PROOF.test(broken))) continue;
        evidence = broken || evidence;
      }
      item.state = v.done === true && evidence ? "done" : "open";
      item.evidence = evidence || "The judge gave nothing that shows it.";
      item.by = "judge";
      if (item.state === "open") delete m.claims[item.id];
    }
    const open = L.items.filter((i) => i.state === "open"),
      done = !open.length && !failing.length;
    const missing = done
      ? []
      : [
          ...failing.map((c) => `The check “${c.name}” fails: ${cutTo(c.detail || "", 200)}`),
          // (Without what it says of items that are met and stay so.)
          ...(Array.isArray(said.missing) ? said.missing : [])
            .map((x: unknown) => cutTo(String(x || ""), 400))
            .filter(Boolean)
            .filter((x: string) => {
              const ids = (x.match(/\b[ip]\d+\b/g) || []).filter((id) => L.items.some((i) => i.id === id));
              return !ids.length || ids.some((id) => L.items.find((i) => i.id === id)?.state === "open");
            }),
        ].slice(0, 10);
    // (It named nothing, though items are open: they are what's missing.)
    if (!done && missing.length === failing.length)
      missing.push(...open.slice(0, 8).map((i) => `${i.text}${i.evidence ? ` (${i.evidence})` : ""}`));
    r.verdict = { by: model, done, missing, at: Date.now() };
    save(e);
    return done;
  };
  let done = await verdictOf(first);
  // Everything met, says the round's judge: the model for the final verdict looks at the same before it's "done".
  if (done && L.finalJudge && L.finalJudge !== first) {
    const last = await verdictOf(L.finalJudge);
    if (last === null) note(r, "the final judge's answer couldn't be read: the round's judge stands");
    else done = last;
  }
  if (done === null) {
    note(r, "the judge's answer couldn't be read");
    return false;
  }
  m.opens.push(
    L.items
      .filter((i) => i.state === "open")
      .map((i) => i.id)
      .sort()
      .join(" "),
  );
  m.opens.splice(0, Math.max(0, m.opens.length - 6));
  // (Open only for want of proof, nothing said to be wrong: counted, see `arguing`.)
  const open = L.items.filter((i) => i.state === "open");
  m.proof = open.length && !failing.length && open.every((i) => PROOF.test(i.evidence || "")) ? (m.proof || 0) + 1 : 0;
  delete m.edited;
  delete m.looked;
  return done;
}
