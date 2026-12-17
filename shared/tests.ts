// A project's tests as a step (server/code/tests.ts): the person's own command ("npm test"), run as them in the
// project's folder by hand, or in a chat's folder when a code turn of the project ends that changed files. What the
// server and the page say to each other about it.
//
// The command is the person's alone. It is set only by PATCH /api/projects/:id {tests} from a page of this computer
// (a browser's own request: a local Origin and Sec-Fetch-Site "same-origin"); anything else gets 403, so neither the
// chats' tools (server/code/mcp.ts, server/own/) nor an app's server can set it. A chat's own tools (server/own/git.ts)
// may read it and its runs, and run it only after the person said yes to the command, shown to them; none sets it.
//
// GET  /api/projects/:id/tests?chat=…   → TestsState: that chat's runs (without their output), the one running now in
//                                         the project, the latest of all.
// POST /api/projects/:id/tests          → TestRun: a run by hand, in the project's folder (one still running is replaced).
// POST /api/projects/:id/tests/stop     → {ok}
// GET  /api/projects/:id/tests/:runId   → TestRun with its output.

/** The project's tests (Project.tests). Unset, or an empty command: off, and nothing of them is shown. */
export interface ProjectTests {
  command: string;
  /** Run them when a code turn of the project ends that changed files. */
  afterTurn?: boolean;
  /** A failure after a turn goes back to the chat by itself, up to this many times per message the person sent (0:
   *  never; at most SEND_BACK_MOST). */
  sendBack?: number;
  /** A run is stopped after this many minutes (TEST_MINUTES when unset). */
  minutes?: number;
}
export const SEND_BACK_MOST = 3,
  TEST_MINUTES = 5;

/** One run of a project's tests. `output` only when one run is asked for: its end, when it was long (`cut`). */
export interface TestRun {
  id: string;
  project: string;
  command: string;
  folder: string;
  by: "hand" | "turn";
  /** The chat whose turn it followed, and that answer's `at` (ChatMessage.at). */
  chatId?: string;
  answerAt?: number;
  /** "replaced": a newer run took its place before it was through. */
  state: "running" | "passed" | "failed" | "timeout" | "stopped" | "replaced" | "error";
  startedAt: number;
  ms?: number;
  code?: number | null;
  /** Why it couldn't run ("error"), or why its failure wasn't sent back. */
  note?: string;
  output?: string;
  cut?: boolean;
  /** Its failure went back to the chat by itself: the how-manieth time, of how many. `limit`: it didn't, the times
   *  were used up (this many). */
  auto?: { n: number; of: number };
  limit?: number;
}
export interface TestsState {
  running: TestRun | null;
  last: TestRun | null;
  runs: TestRun[];
}

/** How a failure is put to the chat. `auto`: sent by itself (the server counts those by this beginning). */
export const AUTO_SENT = "The project's tests failed after your changes (sent by itself";
export function failureText(run: TestRun, auto?: { n: number; of: number }) {
  const lines = (run.output || "")
    .replace(/\r\n?/g, "\n")
    .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "")
    .trimEnd()
    .split("\n");
  let end = lines.slice(-120).join("\n");
  if (end.length > 6000) end = end.slice(-6000);
  const why = run.state === "timeout" ? "they were stopped: they took too long" : `exit code ${run.code ?? "unknown"}`;
  const head = auto
    ? `${AUTO_SENT}, ${auto.n} of ${auto.of}: \`${run.command}\`, ${why}).`
    : `The project's tests failed (\`${run.command}\`, ${why}).`;
  return `${head} The end of what they printed:\n\n\`\`\`\n${end.replace(/```/g, "'''") || "(nothing)"}\n\`\`\`\n\nFind out why and fix it. If a test itself is wrong, or can't pass here, say so rather than changing it just to make it pass.`;
}
