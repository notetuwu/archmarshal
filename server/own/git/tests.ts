// A project's tests for a chat: their command and last runs, a run now (asked first) and stopping one.
import type { TestRun } from "../../../shared/tests";
import { runTestsByHand, stopTests, testRuns } from "../../code/tests";
import { readProject } from "../../projects";
import type { OwnResult, OwnTool, Proposal } from "../tools";
import { Refused } from "../where";
import { when, ago, text, PROJECT, projectFor, FOLDER, folderFor } from "./common";

// ---- Tests -----------------------------------------------------------------------------------------------------------

const SET_BY_PERSON =
  "The test command is the user's alone (it runs as them): they set or change it in the project's menu → Tests. You can't, and nothing you send reaches it.";
/** The end of what a run printed, made readable. */
function endOf(run: TestRun, lines = 40, max = 3000): string {
  let out = (run.output || "")
    .replace(/\r\n?/g, "\n")
    .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "")
    .trimEnd()
    .split("\n")
    .slice(-lines)
    .join("\n");
  if (out.length > max) out = `…${out.slice(-max)}`;
  return out || "(it printed nothing)";
}
const STATE: Record<TestRun["state"], string> = {
  running: "running",
  passed: "passed",
  failed: "failed",
  timeout: "stopped: they took too long",
  stopped: "stopped",
  replaced: "stopped: a newer run took its place",
  error: "couldn't run",
};
const runLine = (r: TestRun) =>
  `- ${when(r.startedAt)} (${ago(r.startedAt)}), ${r.by === "hand" ? "by hand" : "after a chat's turn"}: ${STATE[r.state]}${r.code != null && r.state === "failed" ? ` (exit code ${r.code})` : ""}${r.ms != null ? `, took ${Math.round(r.ms / 100) / 10} s` : ""}${r.note ? ` (${r.note})` : ""}`;
const resultOf = (r: TestRun) =>
  `The tests ${STATE[r.state]}${r.code != null && r.state === "failed" ? ` (exit code ${r.code})` : ""}${r.ms != null ? ` after ${Math.round(r.ms / 100) / 10} s` : ""}.${r.note ? ` ${r.note}` : ""} The end of what they printed:\n${endOf(r)}`;

export const testsStatus: OwnTool = {
  name: "tests_status",
  label: ["Look at the tests", "Looking at the tests", "Looked at the tests"],
  kinds: ["chat", "code", "talk"],
  risk: "reads",
  about: (a) => text(a.project),
  description: `A project's tests: its test command (set by the user), whether a run is going on, its last runs (passed or failed, when, how long) and the end of what the latest finished one printed. ${SET_BY_PERSON}`,
  parameters: { type: "object", properties: { project: PROJECT } },
  run: async (a, ctx) => {
    const p = projectFor(a.project, ctx);
    if (!p.tests?.command) return { text: `"${p.name}" has no test command. ${SET_BY_PERSON}` };
    const { runs, running } = testRuns(p.id),
      done = runs.filter((r) => r.state !== "running");
    const last = done[done.length - 1];
    return {
      text: [
        `The tests of "${p.name}": \`${p.tests.command}\`, in ${p.folder}${p.tests.afterTurn ? "; they also run by themselves after a code chat's turn that changed files" : ""}; stopped after ${p.tests.minutes || 5} minutes.`,
        running
          ? `Running now: started ${ago(running.startedAt)} (${running.by === "hand" ? "by hand" : "after a chat's turn"}).`
          : "Not running now.",
        runs.length
          ? `The last runs, latest last:\n${runs.slice(-6).map(runLine).join("\n")}`
          : "They haven't run yet.",
        last ? `The end of what the latest finished run printed:\n${endOf(last)}` : "",
        SET_BY_PERSON,
      ]
        .filter(Boolean)
        .join("\n\n"),
    };
  },
};

/** Waits for a run to end, for at most `ms` (or until the turn is stopped). */
async function waitFor(project: string, id: string, ms: number, signal?: AbortSignal): Promise<TestRun | null> {
  const until = Date.now() + ms;
  for (;;) {
    const r = testRuns(project).runs.find((x) => x.id === id);
    if (!r || r.state !== "running") return r || null;
    if (Date.now() > until || signal?.aborted) return null;
    await new Promise((done) => setTimeout(done, 250));
  }
}

export const testsRun: OwnTool = {
  name: "tests_run",
  label: ["Run the tests", "Running the tests", "Ran the tests"],
  kinds: ["chat", "code", "talk"],
  risk: "changes the computer",
  about: (a) => text(a.project),
  description: `Runs a project's tests now, with its own test command, in its folder (the user is asked first, with the command), and answers with the result: passed or failed and the end of what they printed. When they take longer than a couple of minutes it answers that they're still running: look again later with tests_status. A run going on is stopped first. ${SET_BY_PERSON}`,
  parameters: { type: "object", properties: { project: PROJECT, folder: FOLDER } },
  run: async (a, ctx): Promise<OwnResult | Proposal> => {
    const p = projectFor(a.project, ctx),
      folder = folderFor(p, a.folder, ctx),
      command = p.tests?.command;
    if (!command) throw new Refused(`"${p.name}" has no test command, so there's nothing to run. ${SET_BY_PERSON}`);
    const going = testRuns(p.id).running;
    return {
      ask: `Run the tests of "${p.name}" now? This runs ${command} in ${folder}, as you${going ? " (the run going on now is stopped first)" : ""}.`,
      go: async () => {
        // (Checked again: the person was asked about this command, in this folder.)
        const now = readProject(p.id);
        if (now?.tests?.command !== command)
          throw new Refused("The test command changed since the user was asked: nothing was run. Ask again.");
        let run: TestRun;
        try {
          run = runTestsByHand(p.id, folder);
        } catch (e) {
          throw new Refused((e as Error).message);
        }
        const wait = ctx.kind === "talk" ? 20_000 : 120_000;
        const end = await waitFor(p.id, run.id, wait, ctx.signal);
        if (!end)
          return {
            text: `The tests of "${p.name}" are still running after ${wait / 1000} seconds (\`${command}\`). They go on by themselves: look with tests_status later.`,
          };
        return { text: resultOf(end) };
      },
    };
  },
};

export const testsStop: OwnTool = {
  name: "tests_stop",
  label: ["Stop the tests", "Stopping the tests", "Stopped the tests"],
  kinds: ["chat", "code", "talk"],
  risk: "changes the computer",
  about: (a) => text(a.project),
  description: "Stops a project's tests that are running now (the user is asked first).",
  parameters: { type: "object", properties: { project: PROJECT } },
  run: async (a, ctx): Promise<OwnResult | Proposal> => {
    const p = projectFor(a.project, ctx),
      going = testRuns(p.id).running;
    if (!going) return { text: `The tests of "${p.name}" aren't running: there's nothing to stop.` };
    return {
      // (Without "how long ago": the conductor asks again when the question it would ask now differs.)
      ask: `Stop the tests of "${p.name}" that are running (${going.command}, started at ${new Date(going.startedAt).toLocaleTimeString("en-GB")})?`,
      go: async () =>
        stopTests(p.id)
          ? { text: `Stopped the tests of "${p.name}".` }
          : { text: `The tests of "${p.name}" had ended meanwhile.` },
    };
  },
};
