// The plan: the ask, written as a checklist of what "done" means (or the goal's own sentences, when that fails).
import path from "node:path";
import type { LoopItem } from "../../shared/loop";
import type { ModelMessage } from "../../shared/types";
import { readProject } from "../projects";
import { folderFacts } from "../sharpen";
import { chatInfo, readChat } from "../store";
import { cutTo, type Entry } from "./base";
import { ask, attempts, jsonIn } from "./model";
import { doing, save, set } from "./state";
import { strataGate } from "./strata-gate";

// ---- Plan ----------------------------------------------------------------------------------------------------------------

const PLAN = `You write down what "done" means for a piece of software work, as a short checklist that a builder works against and a reviewer checks, unattended. Answer with JSON only: {"items": ["…", "…"]}.

Size it to the task: 3 to 5 items for a small, precise change (a button, a fix, one function, one setting); up to 12 only for building an app or for a broad goal. Few weighty items are better than many small ones.

Each item is a RESULT the person sees or gets, concrete enough that the code, the browser or a screenshot can show whether it holds. Say what is seen or what happens ("A Retry button shows under a message that got no answer, and pressing it sends that message again"), not "works well". First the main things the goal asks for; then, only where it matters for this goal, what must not break (bad input, an empty state, a reload) and, for something with a page, how it looks and is used.

Never an item: a step of the work or its process (installing, running a command, committing); what the automatic checks decide anyway (the tests, the type check and the build passing, no errors in the console: these are run after every round and count by themselves); a constraint of the ask said again ("the changes stay in src/", "no new dependencies"); anything the goal doesn't ask for or imply. Each item is one sentence, in the language of the goal.`;

/** An item that is a check or a step of the work, not a result (a model writes them all the same): left off the list. */
const PROCESS =
  /^[`"“']?(npm|npx|pnpm|yarn|tsc|node|git|cargo|go|pytest|running|run)\b|\b(type ?check|typecheck|tsc|the build|build script|test suite|(unit |existing |all |the )tests?|lint(er|ing)?|npm (run |install|test|ci)\w*)\b[^.]{0,60}\b(pass(es|ing)?|succeeds?|completes?|exits?|clean(ly)?|without errors?|no errors?|green)\b/i;

/** What the checklist is when the model can't be got to write one: the goal's own sentences. */
function planFromGoal(goal: string): string[] {
  const parts = goal
    .split(/(?<=[.!?;])\s+|\n+/)
    .map((s) => s.replace(/^[-*\d.)\s]+/, "").trim())
    .filter((s) => s.length > 12);
  const list = (parts.length > 1 ? parts : [goal.trim()]).slice(0, 8).map((s) => cutTo(s, 300));
  return [...list, "It runs without errors, and the project's own tests and build (if it has any) pass."];
}

/** What the project is called (the copy's own folder is named after the chat). */
export const projectName = (e: Entry) => {
  const id = chatInfo(e.chatId)?.project,
    p = id ? readProject(id) : null;
  return p ? path.basename(p.folder) || p.name : "";
};

export async function plan(e: Entry) {
  const L = e.loop,
    chat = readChat(e.chatId),
    folder = chat?.place?.path || "";
  const messages: ModelMessage[] = [
    { role: "system", content: PLAN },
    {
      role: "user",
      content: `${folder ? `Where it is built:\n${folderFacts(folder, projectName(e))}\n\n` : ""}The goal:\n\n${L.goal}`,
      ...(e.mine.images?.length ? { images: e.mine.images } : {}),
    },
  ];
  let texts: string[] = await attempts(e, "The model", async () => {
    await strataGate(e, e.mine.model);
    set(e, "planning");
    doing(e, "Writing the checklist of what “done” means");
    // (An answer that can't be read is asked for once more; after that the goal's own sentences are the list.)
    for (let n = 0; n < 2; n++) {
      const said = jsonIn(await ask(e, e.mine.model, messages, 10)),
        raw = Array.isArray(said) ? said : said?.items;
      const list = (Array.isArray(raw) ? raw : [])
        .map((x: any) => cutTo(String(typeof x === "string" ? x : x?.text || ""), 300))
        .filter((s: string) => s.length > 3);
      const results = list.filter((t: string) => !PROCESS.test(t));
      if (list.length >= 2) return (results.length >= 2 ? results : list).slice(0, 12);
    }
    return [];
  });
  if (!texts.length) texts = planFromGoal(L.goal);
  // (What the person put on the list meanwhile stays, after the plan's.)
  const own = L.items.filter((i) => i.own),
    taken = new Set(own.map((i) => i.id));
  let k = 0;
  L.items = [
    ...texts.map((text): LoopItem => {
      do k++;
      while (taken.has(`i${k}`));
      return { id: `i${k}`, text, state: "open" };
    }),
    ...own,
  ];
  // (A small task doesn't need many rounds: a few, unless the person said how many.)
  if (!e.mine.roundsGiven && L.items.length <= 5) L.maxRounds = Math.min(L.maxRounds, 4);
  save(e);
}
