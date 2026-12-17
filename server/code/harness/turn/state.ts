// What one start of the harness keeps while it works through a turn (once.ts): the process, what was said back and
// forth with it, its steps, and what it waits for. Every part of the turn is handed this one object.
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import type { CodeAllow, CodeStep } from "../../../../shared/code";
import type { Queued } from "../../../../shared/projects";
import type { circles, Nudge } from "../../circles";
import type { Scope } from "../../scope";
import type { CodeRun } from "../common";
import type { How } from "../models";

export interface Turn {
  r: CodeRun;
  /** The session it goes on with (none: a fresh one). */
  resume: string | undefined;
  /** The model got a message the person sent while it worked (run.ts). */
  pickedUp: (q: Queued) => void;
  how: How;
  /** A Claude model (the plan's or by key); `local`: a model on this computer. */
  first: boolean;
  local: boolean;
  scope: Scope;
  child: ChildProcessWithoutNullStreams;
  /** Lets go of what was made for this start (the files of its settings, the app's own tools). */
  forget: () => void;
  resolve: () => void;
  reject: (e: Error) => void;

  buf: string;
  stderr: string;
  result: any;
  settled: boolean;
  /** A pause for another request to the model, with no step since: the next text starts a paragraph. */
  gap: boolean;
  endTimer?: NodeJS.Timeout;
  /** The steps of this run by the tool call's id; when each started; the calls of the message being streamed by their place in it. */
  steps: Map<string, CodeStep>;
  began: Map<string, number>;
  inputs: Map<string, any>;
  streamed: Set<string>;
  asked: Set<string>;
  /** Characters streamed since the speed was last said (rate.ts). */
  chars: number;
  rateTimer?: NodeJS.Timeout;

  // Messages to the harness: each is written with an id of its own, and the harness says (by writing it back) when
  // the model gets it; until then it waits in the harness's own queue, from which it can still be taken back. The
  // first is the turn's; the others are what the person sends meanwhile. A result ends the run only when nothing
  // waits any more: otherwise the harness goes straight on with what does, and so does the answer.
  sent: Map<string, Queued | null>;
  untaken: Set<string>;
  asks: Map<string, (r: any) => void>;
  // Jobs it runs in the background (a command or a helper started with run_in_background), as it lists them. While
  // there are any, the run stays open after a turn's result, as Claude Code's own terminal does: when one finishes,
  // the harness starts a turn by itself to take it up, and its words go on in the same answer. Closing the input
  // instead ended the harness and every job with it.
  bg: { id: string; description: string }[];
  bgQuiet?: NodeJS.Timeout;
  closing: boolean;
  idle: boolean;
  interrupted: boolean;
  lastUsed: number;
  countedAt: number;
  counting: boolean;
  misses: number;
  again?: NodeJS.Timeout;
  // A model on this computer is watched for going round in circles (code/circles), through the harness's hooks:
  // what it was told, by the tool call it was told at; and why its turn was stopped, when it was.
  watch: ReturnType<typeof circles> | null;
  nudged: Map<string, Nudge>;
  // In plan mode its commands are judged here, through the same hooks, before the harness's own plan mode looks at
  // them: what only reads runs, the rest is refused with why (code/policy, judgeLook). The harness's own judgement
  // of a command it doesn't see as reading needs a safety check on Anthropic's servers: with any other model it
  // refused every such command, so a plan couldn't even list another project's folder.
  planHooks: boolean;
  circled: string;
  /** How the turn is told of a mode change, of a question of the app's own tools, and stopped (once.ts). */
  remode?: (a: CodeAllow) => void;
  askOwn?: (name: string, useId: string, question: string) => Promise<boolean | null>;
  stop?: () => void;
}

/** A turn as it starts. */
export function newTurn(
  base: Pick<
    Turn,
    "r" | "resume" | "pickedUp" | "how" | "first" | "local" | "scope" | "child" | "forget" | "resolve" | "reject"
  >,
  watch: Turn["watch"],
): Turn {
  return {
    ...base,
    buf: "",
    stderr: "",
    result: null,
    settled: false,
    gap: false,
    steps: new Map(),
    began: new Map(),
    inputs: new Map(),
    streamed: new Set(),
    asked: new Set(),
    chars: 0,
    sent: new Map(),
    untaken: new Set(),
    asks: new Map(),
    bg: [],
    closing: false,
    idle: false,
    interrupted: false,
    lastUsed: 0,
    countedAt: 0,
    counting: false,
    misses: 0,
    watch,
    nudged: new Map(),
    planHooks: base.r.allow === "plan",
    circled: "",
  };
}
