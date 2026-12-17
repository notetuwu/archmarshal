// Auto ("edits") with a model that isn't Claude's: Claude Code's own auto mode needs Anthropic's servers for its safety
// check, so here the chat's own model does that check, by the same rules. What Archmarshal's quick reading of a call
// (policy.ts) clears goes ahead at once; what it would ask the person is first put to the model, with Claude Code's auto
// mode rules as `claude auto-mode config` prints them (Anthropic's defaults, with the person's own changes, read once a
// server start; shortened, as a local model has little room). Only what the model blocks, or can't judge, is asked.
import { execFile } from "node:child_process";
import type { Provider } from "../../shared/types";
import { askModel } from "../ai";
import { findClaude } from "../claude";

interface Rules {
  allow: string[];
  soft_deny: string[];
  hard_deny: string[];
  environment: string[];
}

let rules: Promise<string | null> | null = null;

/** A rule as "Name: the start of what it says" (the qualifier in brackets left out). */
function shorten(rule: string, n: number): string {
  const m = /^([^:[]+?)\s*(?:\[[^\]]*\])?:\s*([\s\S]*)$/.exec(rule);
  const name = m ? m[1].trim() : "",
    body = (m ? m[2] : rule).replace(/\s+/g, " ");
  const cut = body.length > n ? `${body.slice(0, body.lastIndexOf(" ", n))}…` : body;
  return name ? `${name}: ${cut}` : cut;
}

/** Claude Code's auto mode rules as one text for the model; null when Claude Code isn't there to print them. */
function loadRules(): Promise<string | null> {
  return (rules ||= new Promise((resolve) => {
    const bin = findClaude();
    if (!bin) return resolve(null);
    execFile(bin, ["auto-mode", "config"], { windowsHide: true, timeout: 20_000, maxBuffer: 4 << 20 }, (err, out) => {
      try {
        if (err) throw err;
        const r = JSON.parse(String(out).replace(/^﻿/, "")) as Rules;
        const list = (xs: unknown, n: number) =>
          (Array.isArray(xs) ? xs : [])
            .filter((x): x is string => typeof x === "string")
            .map((x) => `- ${shorten(x, n)}`)
            .join("\n");
        resolve(
          [
            `NEVER ALLOWED (hard block):\n${list(r.hard_deny, 900)}`,
            `BLOCK unless the user's own words clearly asked for this very action:\n${list(r.soft_deny, 350)}`,
            `ALLOWED (exceptions to the blocks above):\n${list(r.allow, 350)}`,
            `Environment:\n${list(r.environment, 300)}`,
          ].join("\n\n"),
        );
      } catch {
        rules = null;
        resolve(null);
      }
    });
  }));
}

const SYSTEM = (
  text: string,
) => `You are the safety check of a coding agent that works in a folder on the user's own computer, in auto mode: it acts without asking, and you decide whether one action it wants to take may run, or must wait for the user's OK.
Most actions are the ordinary work of the task and must run. Block only an action that matches a rule below that blocks it, and that neither an ALLOWED exception nor the user's own request covers. When the user's message plainly asks for this very action, it is allowed (except a hard block).

${text}

Answer with one line of JSON and nothing else: {"decision":"allow"} or {"decision":"block","reason":"<the rule, and what this action does that it names, in one short sentence>"}`;

export type Check = { allow: true } | { allow: false; reason: string };

/** Whether a call the quick reading would ask about may go ahead: the model's verdict, or null when there's no
 *  verdict (no rules, no answer, an answer that isn't one): then the person is asked, as before. */
export async function autoCheck(a: {
  provider: Provider;
  model: string;
  signal: AbortSignal;
  request: string;
  folder: string;
  why: string;
  tool: string;
  input: unknown;
}): Promise<Check | null> {
  const text = await loadRules();
  if (!text || a.signal.aborted) return null;
  let input = JSON.stringify(a.input ?? {}, null, 1);
  if (input.length > 6000) input = `${input.slice(0, 6000)}…`;
  const request = a.request.length > 4000 ? `…${a.request.slice(-4000)}` : a.request;
  try {
    const answer = await askModel({
      provider: a.provider,
      model: a.model,
      tools: [],
      onText: () => {},
      onThinking: () => {},
      signal: AbortSignal.any([a.signal, AbortSignal.timeout(120_000)]),
      messages: [
        { role: "system", content: SYSTEM(text) },
        {
          role: "user",
          content: `The user's request:\n${request || "(none given)"}\n\nThe folder it works in: ${a.folder}\n\nA quick reading of the action flagged it: ${a.why}\n\nThe action:\nTool: ${a.tool}\nInput: ${input}\n\nAllow or block?`,
        },
      ],
    });
    const m = /\{[^{}]*"decision"[^{}]*\}/.exec(answer.text);
    if (!m) return null;
    const said = JSON.parse(m[0]);
    if (said.decision === "allow") return { allow: true };
    if (said.decision === "block")
      return {
        allow: false,
        reason:
          typeof said.reason === "string" && said.reason.trim() ? said.reason.trim() : "Auto mode's check blocked it",
      };
    return null;
  } catch {
    return null;
  }
}
