// When the tests run besides by hand (a code turn's end), what Archmarshal's own tools call, and the routes.
import type { Project } from "../../../shared/projects";
import type { Part } from "../../../shared/types";
import type { TestRun, TestsState } from "../../../shared/tests";
import { readProject } from "../../projects";
import { bare, runsOf, type Reply } from "./kept";
import { live, startTests, stopTests } from "./run";

/** A code turn of a project's chat ended (harness.ts calls this as it ends): when it changed files and the project
 *  runs its tests after a turn, they run now, in the chat's folder. */
export function afterTurn(r: {
  chat: { id: string; project?: string; messages: { role: string; at: number }[] };
  folder: string;
  parts: Part[];
  signal: AbortSignal;
}) {
  if (r.signal.aborted || !r.chat.project) return;
  const p = readProject(r.chat.project);
  if (!p?.tests?.command || !p.tests.afterTurn) return;
  const changed = r.parts.some(
    (x) => x.type === "code" && (x.kind === "edit" || x.kind === "write") && x.status === "done",
  );
  if (!changed) return;
  const answer = r.chat.messages.findLast((m) => m.role === "assistant");
  try {
    startTests(p, { by: "turn", folder: r.folder, chatId: r.chat.id, answerAt: answer?.at });
  } catch {
    /* the turn's end isn't held up by its tests */
  }
}

// ---- For Archmarshal's own tools (server/own/git/) -----------------------------------------------------------------
// They read the runs, start one by hand (after the person said yes to the command, shown to them) and stop one. The
// command is still only the project's own, read from its file here: nothing they're called with reaches it.

/** The project's runs kept (the latest last, with their output's end), and the one going on now. */
export const testRuns = (project: string): { runs: TestRun[]; running: TestRun | null } => ({
  runs: runsOf(project).slice(),
  running: live.get(project)?.run || null,
});
/** A run by hand of the project's own command, in its folder (or the folder of one of its chats, `folder`). */
export function runTestsByHand(project: string, folder?: string): TestRun {
  const p = readProject(project);
  if (!p?.tests?.command) throw new Error("This project has no test command.");
  return startTests(p, { by: "hand", folder: folder || p.folder });
}

// ---- The routes (/api/projects/:id/tests…, from server/projects/) ---------------------------------------------------

export function handleTests(
  method: string,
  p: Project,
  rest: string[],
  query: URLSearchParams | null,
  reply: Reply,
): boolean {
  const list = runsOf(p.id);
  if (!rest.length && method === "GET") {
    const chat = query?.get("chat") || "",
      running = live.get(p.id)?.run;
    const state: TestsState = {
      running: running ? bare(running) : null,
      last: list.length ? bare(list[list.length - 1]) : null,
      runs: chat ? list.filter((r) => r.chatId === chat).map(bare) : [],
    };
    reply(200, state);
  } else if (!rest.length && method === "POST") {
    if (!p.tests?.command) {
      reply(400, { error: "This project has no test command. Set one first (the project's menu → Tests)." });
      return true;
    }
    reply(200, bare(startTests(p, { by: "hand", folder: p.folder })));
  } else if (rest.length === 1 && rest[0] === "stop" && method === "POST") reply(200, { ok: stopTests(p.id) });
  else if (rest.length === 1 && method === "GET") {
    const run = list.find((r) => r.id === rest[0]);
    if (run) reply(200, run);
    else reply(404, { error: "That run isn't kept any more." });
  } else return false;
  return true;
}
