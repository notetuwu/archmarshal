// Code mode's turn: the Claude Code harness (`claude -p`, no window) run in the chat's folder, with the chat's model
// behind it, and everything it does streamed to the page as steps that open: a file read, an edit, a command.
//
// The harness is talked to as the editor extensions talk to it: one JSON object per line in both directions
// (stream-json). It writes what the model says as it comes, every tool it calls and what came back; and when a tool
// needs the person's say (a command, an edit under "ask"), the model has a question for them (AskUserQuestion) or, in
// plan mode, a plan it wants to carry out (ExitPlanMode), it
// writes a `can_use_tool` request and waits for the answer on its input. The step is then "asking" in the page, and
// the person's answer comes back through POST /api/code/approve.
//
// Which models can drive it: the ones whose server speaks Anthropic's API, since that's all the harness speaks. The
// person's Claude plan (the harness as they use it themselves, their login); Strata and Ollama (both serve
// /v1/messages at their root); an Anthropic key; OpenRouter (which has an endpoint made for it). For all but the plan
// the harness gets a config folder of its own under data/, so the person's login, settings, memory and connectors
// are neither used nor sent anywhere.
import { type ChildProcessWithoutNullStreams, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { Chat, ChatEvent, ContextPart, ContextUse, Part, Provider } from "../../shared/types";
import type { CodeAllow, CodeApproval, CodeQuestion, CodeStep } from "../../shared/code";
import { autoCheck } from "./autocheck";
import { findClaude } from "../claude";
import { DATA, readSettings } from "../store";
import os from "node:os";
import crypto from "node:crypto";
import { usedFolder } from "./workspace";
import type { Inbox } from "../runs";
import type { Queued } from "../../shared/projects";
import { mcpFor } from "./mcp";
import {
  commandNamesHidden,
  denySettings,
  hidden,
  namesHidden,
  placeOf,
  type Scope,
  scopeOf,
  scopeWords,
} from "./scope";
import { judge, judgeLook } from "./policy";
import { asksSwarm } from "./swarm-words";
import { afterTurn } from "./tests";
import { readProject } from "../projects";
import { readChat, writeChat } from "../store";
import { roomFor } from "../local";
import { strataReady } from "../strata";
import { circles, type Nudge } from "./circles";
import { answerOk, takeMade } from "../own/ask";
import { ownLabel } from "../own/tools";

export interface CodeRun {
  /** What the person sends while the turn works (runs.ts): handed to the harness as it comes, which reads it at its
   *  next break between two steps. */
  inbox?: Inbox;
  chat: Chat;
  text: string;
  folder: string;
  allow: CodeAllow;
  found: { provider: Provider; model: string };
  signal: AbortSignal;
  send: (ev: ChatEvent) => void;
  save: () => void;
  parts: Part[];
  grow: (type: "text" | "thinking", delta: string) => void;
  /** Deep research is on for this message: the model looks at the folder, then has it researched on the web (research.ts). */
  research?: (question: string, context: string) => Promise<string>;
}

/** What's kept of a command's output or an edit's text. */
const CUT = 20_000;
const cut = (s: string, n = CUT) =>
  s.length > n ? `${s.slice(0, n)}\n… (${(s.length - n).toLocaleString()} more characters)` : s;
const short = (s: string, n = 80) => {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
};

/** The harness's tools that make sense here (names this version doesn't have are skipped by it). Left out: the ones
 *  for its own terminal (plan mode, worktrees, schedules), which also keeps what a small local model has to read short. */
const TOOLS = [
  "Bash",
  "PowerShell",
  "Read",
  "Edit",
  "Write",
  "Glob",
  "Grep",
  "NotebookEdit",
  "Task",
  "TodoWrite",
  "TaskStop",
  "BashOutput",
  "KillShell",
  "WebFetch",
  "AskUserQuestion",
  "ExitPlanMode",
];
/** Left out for a model on this computer, so it has fewer to choose between: it has no notebooks to edit. (Helpers
 *  stay, with HELPERS_LOCAL saying how to use them there; PowerShell stays: on Windows it's what a Claude in its
 *  place would use too.) */
const NOT_LOCAL = ["NotebookEdit"];

/** A model on this computer can start helpers too (Task), and is told what that's good for there: the helpers are the
 *  same model on the same computer, which answers one request at a time unless Settings says it can do more
 *  (ai.localHelpers), so several at once are no faster. A helper
 *  is worth it for its fresh context: a self-contained piece of work that would otherwise fill this conversation.
 *  Asked to split work among many ("swarm"), it divides the work and hands the pieces out one after another. */
const helpersLocal = (n: number) =>
  ` You can start helpers (the Task tool). They are this same model on this computer${n > 1 ? `, which is set up to work on ${n} things at once: have at most ${n} helpers at work at the same time (start them in one message so they run side by side), and wait for their reports before starting more` : ", which works on one thing at a time, so start one helper, wait for what it reports, then start the next: several at once are no faster and only wait for each other"}. A helper is worth it when a piece of the work stands by itself and would otherwise fill your own context (searching a large codebase, reading many files to answer one question, a side task with its own checks): tell it everything it needs, since it knows nothing of this conversation, and what to report back. When the user asks you to split work among several helpers or to swarm it, do exactly that${n > 1 ? "" : " in turn"}: write down the pieces as a to-do list first, hand them to helpers ${n > 1 ? `${n} at a time` : "one after another"}, check what each reports, and put the results together yourself. Small things you simply do yourself.`;
/** For a model on this computer: it thinks fast but shallow, so it's asked to aim before it works, to keep to what was
 *  asked, and to stop once it can answer. Short on purpose: long instructions hurt a small model. (Measured on
 *  2026-12-12, code/circles.ts: without "do only what was asked" it went off fixing a failing test and rebuilding a
 *  bundle it had not been asked about; it searched with ls and find in the shell where Glob and Grep would do.) */
const LOCAL = `

How to work here, in few steps:
- Before your first tool call, say in one sentence what you need to find out and where it most likely is.
- Find files with Glob and Grep and read them with Read, not with ls, find, grep, cat or sed in the shell. Make the calls that don't depend on each other in one message.
- Do only what was asked. Leave other problems you notice (a failing test, an old build) as they are and mention them at the end.
- Before you change anything, say in one sentence what is wrong and what you will change. If two tries at the same thing fail, stop and say what you found.
- As soon as you can answer, stop calling tools and answer.`;
/** For a model on this computer, outside Keep going and plan mode: who checks its work. Measured on 2026-12-12 on a
 *  copy of Archmarshal itself (code/circles.ts): after a right edit it went on to prove it worked, as the project's
 *  CLAUDE.md says to (type-check, install, start the app, open the browser, end processes by name), up to 49 calls for
 *  a change of 4. So it's told whether the app runs the project's check after its turn (shared/tests.ts) or there is
 *  none, and that this comes before what the project's own files say. Outside a project there is none. */
function checkWords(chat: Chat): string {
  const tests = chat.project ? readProject(chat.project)?.tests : undefined,
    command = tests?.command?.trim();
  const how =
    command && tests?.afterTurn
      ? `The app runs the project's check (${command}) by itself after your turn when you changed files, and sends you what fails. So don't check, build or run anything yourself: once your change is made, answer.`
      : command
        ? `The project's check is: ${command}. Once your change is made you may run it once; then answer, with what it said.`
        : "Once your change is made, read the lines you changed back once. Then, if the project has a quick check that runs as it is (a type-check, a lint or its tests: package.json's scripts or the project's notes name it), run that one command once. If it can't run here (nothing is installed, or it needs setting up), don't set it up: leave it. Then answer, and say plainly what was checked and what wasn't. Don't say it works when nothing was run: say the change is made and not yet checked.";
  return `\n\nChecking your work (this rule of the app comes before anything the project's own files, CLAUDE.md and the like, say about checking, building or running): ${how} Don't install packages, start servers or the app, open the browser, or end processes unless the user's message asks for that. Never end programs by their name: only what you started, by its process id.`;
}
/** The browser, for a model on this computer outside Keep going: when it's asked for (see checkWords). */
const LOOKS_LOCAL =
  " You have a browser of your own for pages on this computer (the archmarshal tools browser_open, browser_screenshot, browser_click, browser_type, browser_text, browser_console, browser_inspect): use it when the user asks you to look at a page or to check something in the browser.";

/** For a model on this computer, with the first message of a session: the folder's files, so it doesn't spend its
 *  first steps listing them with ls and find (measured on 2026-12-12: it did that in nearly every task, two steps on
 *  average). Git's list when the folder is a repository (what .gitignore leaves out isn't in it), else the folder
 *  walked without node_modules and the like. A longer list gives each folder on a line with its files' names (on a copy
 *  of Archmarshal, 302 files: 48 searches in five tasks three times instead of 61 with only the folders' counts, 31
 *  calls instead of 38); a very long one only its folders with how many files each holds. */
function folderMap(folder: string): string {
  let files: string[] = [];
  const git = spawnSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
    cwd: folder,
    encoding: "utf8",
    windowsHide: true,
    timeout: 4000,
    maxBuffer: 16 << 20,
  });
  if (git.status === 0 && git.stdout.trim()) files = git.stdout.split(/\r?\n/).filter(Boolean);
  else {
    const skip = /^(node_modules|\.git|\.venv|venv|__pycache__|\.next|\.cache|target)$/;
    const walk = (dir: string, rel: string) => {
      let names: fs.Dirent[] = [];
      try {
        names = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const n of names) {
        if (files.length >= 5000) return;
        if (n.isDirectory()) {
          if (!skip.test(n.name)) walk(path.join(dir, n.name), `${rel}${n.name}/`);
        } else files.push(`${rel}${n.name}`);
      }
    };
    walk(folder, "");
  }
  if (!files.length) return "";
  files.sort();
  const MAX = 150;
  if (files.length <= MAX)
    return `(From the app: the files in this folder now, so you needn't list them.)\n${files.join("\n")}\n\n`;
  // (More: each folder on a line with its files' names, while that stays short enough.)
  const byDir = new Map<string, string[]>();
  for (const f of files) {
    const at = f.lastIndexOf("/"),
      dir = at < 0 ? "" : f.slice(0, at + 1);
    byDir.set(dir, [...(byDir.get(dir) || []), f.slice(at + 1)]);
  }
  const grouped = [...byDir].map(([dir, names]) => `${dir || "./"}: ${names.join(", ")}`).join("\n");
  if (grouped.length <= 12_000)
    return `(From the app: the files in this folder now, ${files.length.toLocaleString("en")} in all, each folder with its files, so you needn't list them.)\n${grouped}\n\n`;
  // (Too many to list: the folders two deep, with their counts, and the files at the top.)
  const counts = new Map<string, number>();
  for (const f of files) {
    const parts = f.split("/");
    const key = parts.length > 1 ? `${parts.slice(0, Math.min(2, parts.length - 1)).join("/")}/` : f;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const rows = [...counts]
    .slice(0, MAX)
    .map(([k, n]) => (k.endsWith("/") ? `${k} (${n} file${n === 1 ? "" : "s"})` : k));
  return `(From the app: what this folder holds now, ${files.length.toLocaleString("en")} files in all, so you needn't list it; find files in it with Glob.)\n${rows.join("\n")}${counts.size > MAX ? `\n… and ${counts.size - MAX} more` : ""}\n\n`;
}

const SYSTEM =
  "You are working inside the user's personal assistant app, in the folder shown beside the chat. They see every step you take (each file you read, each command) and every file change live, and can open any file there, so be brief: don't paste whole files or long outputs back into your answer, say in a few plain sentences what you did and what's left.";
/** (Not in Keep going: nobody is there to answer.) */
/** Plan mode: what its commands may do (code/policy.ts, judgeLook, through the harness's hooks). */
const PLAN_LOOKS =
  " While planning, commands that only read run (ls/dir, cat/Get-Content, rg/grep/Select-String, Get-ChildItem, git status/log/diff/show), in this project's folders and outside them: use them to look at the code and at what the request names. What changes things, installs, builds, tests or reaches the network is refused until the plan is approved: put it in the plan as a step.";
const ASKS =
  " When what they want can be understood in ways that lead to different work, ask them with the AskUserQuestion tool before starting rather than guessing.";
/** Every code chat has a browser of its own (code/browser.ts, given to it by code/mcp.ts). */
const LOOKS =
  " You have a browser of your own for pages on this computer (the archmarshal tools browser_open, browser_screenshot, browser_click, browser_type, browser_text, browser_console, browser_inspect): to see a page you built or changed, open it there and look, rather than assuming it works.";
/** Keep going (shared/loop.ts): how to work in a loop. General and the same every round; what this round is about is
 *  in the round's own message (server/loop.ts). */
const LOOP = `

You are in "Keep going": you work unattended, round after round, until a checklist of what "done" means is met. The person is not watching and can't answer. Never ask them anything and never wait for them: decide yourself, and write down what you assumed with loop_note (a question only they can answer goes there too, as kind "question"). Look at what you build: start the app on this computer and use the browser tools rather than assuming a page works. When you have checked that an item of the checklist is met, say so with loop_item (its id, and what shows it: a test's name, a picture's name, what the console says). When you believe all are met, call loop_done and end your turn. Your own word never closes an item: after each round your work is committed, checks run and a judge looks.
Work only inside your own folder, and keep logs and temporary files there too (not in /tmp or the home folder). The usual work there is never held up. Commands that reach other computers (git push, ssh, deploying), change this computer (installing programs or global packages) or touch files outside your folder wait until the person allows them, which can take hours: do without them where you can, and note it with loop_note. Start servers in the background; to see one is up, wait a few seconds and open its page with browser_open (it waits for the page to load, and says so if nothing answers) rather than polling log files in a loop. Stop them by their process id, never by name (taskkill /IM node.exe or pkill node would end this app too). Don't open windows on the person's screen (no "start", no "explorer", no editor): use your own browser tools.`;
/** A chat in quiet mode (Chat.quiet). */
const QUIET =
  "\n\nQuiet mode: say only what's necessary. No narration between steps and no announcing what you're about to do: work in silence, and end the turn with one short summary (what was done, what's left, anything critical).";

// ---- Which models ----------------------------------------------------------------------------------------------------

type How = "plan" | "strata" | "ollama" | "anthropic" | "openrouter";
const howOf = (p: Provider): How | null =>
  p.kind === "claude"
    ? "plan"
    : p.id === "strata"
      ? "strata"
      : p.kind === "ollama"
        ? "ollama"
        : p.cloud === "anthropic" && p.apiKey
          ? "anthropic"
          : p.cloud === "openrouter" && p.apiKey
            ? "openrouter"
            : null;

/** Whether this model can drive the harness (and so whether Code is offered with it). */
export function canCode(provider: Provider): boolean {
  return !!howOf(provider) && !!findClaude();
}

/** The harness's own folder for everything that isn't the person's plan: no login, no settings, no memory of theirs. */
const CONFIG = path.join(DATA, "code", "claude-config");

/** The environment and the arguments that point the harness at this model. */
function pointAt(found: CodeRun["found"]): { env: NodeJS.ProcessEnv; args: string[] } {
  const how = howOf(found.provider)!,
    ai = readSettings().ai,
    env: NodeJS.ProcessEnv = { ...process.env };
  // (Dev servers the model starts must not open a window on the person's screen: Vite, webpack and the like read
  // BROWSER, and "none" means open nothing — the page is looked at with the browser tools instead.)
  env.BROWSER = "none";
  if (how === "plan") {
    // The plan's login, never a key or another server from the environment.
    for (const k of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "ANTHROPIC_MODEL"])
      delete env[k];
    return { env, args: found.model && found.model !== "default" ? ["--model", found.model] : [] };
  }
  // Nothing inherited that says where to ask or how (a key, a cloud to use, limits); where Git Bash is stays.
  for (const k of Object.keys(env))
    if (/^(ANTHROPIC_|CLAUDE_CODE_|CLAUDECODE$|CLAUDE_CONFIG_DIR$)/i.test(k) && !/GIT_BASH/i.test(k)) delete env[k];
  fs.mkdirSync(CONFIG, { recursive: true });
  Object.assign(env, {
    CLAUDE_CONFIG_DIR: CONFIG,
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    DISABLE_AUTOUPDATER: "1",
    DISABLE_TELEMETRY: "1",
  });
  // (The harness asks for "its" small and big models by these names: all are the one model.)
  const names = {
    ANTHROPIC_MODEL: found.model,
    ANTHROPIC_SMALL_FAST_MODEL: found.model,
    ANTHROPIC_DEFAULT_SONNET_MODEL: found.model,
    ANTHROPIC_DEFAULT_OPUS_MODEL: found.model,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: found.model,
  };
  if (how === "anthropic") {
    env.ANTHROPIC_API_KEY = found.provider.apiKey;
    return { env, args: ["--model", found.model] };
  }
  if (how === "openrouter")
    Object.assign(env, names, {
      ANTHROPIC_BASE_URL: "https://openrouter.ai/api",
      ANTHROPIC_AUTH_TOKEN: found.provider.apiKey,
      ANTHROPIC_API_KEY: "",
    });
  // (A model on this computer goes without the harness's own memory of the folder: its instructions are about 600
  // tokens of every request, read again and again by a model that is slow to read, and it rarely wrote one. Measured
  // on 2026-12-12, code/circles.ts. The tools it never used were left in: taking them out saved only 200 more.)
  if (how === "strata" || how === "ollama") env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = "1";
  if (how === "strata")
    Object.assign(env, names, {
      ANTHROPIC_BASE_URL: ai.strataUrl,
      ANTHROPIC_AUTH_TOKEN: "strata-local",
      CLAUDE_CODE_MAX_CONTEXT_TOKENS: String(ai.strataCtx),
      CLAUDE_CODE_MAX_OUTPUT_TOKENS: "8192",
      // (It names a level in every request, "high" unless told otherwise, and that wins over the one Strata was started with.)
      CLAUDE_CODE_EFFORT_LEVEL: ai.codeEffort === "xhigh" ? "max" : ai.codeEffort === "off" ? "low" : ai.codeEffort,
    });
  // (Any Ollama: this computer's, or one on another computer of the person's, which speaks the same Anthropic API.)
  if (how === "ollama")
    Object.assign(env, names, {
      ANTHROPIC_BASE_URL: found.provider.baseUrl,
      ANTHROPIC_AUTH_TOKEN: found.provider.apiKey || "ollama",
      CLAUDE_CODE_MAX_CONTEXT_TOKENS: String(ai.numCtx),
      CLAUDE_CODE_MAX_OUTPUT_TOKENS: "8192",
    });
  return { env, args: [] };
}

/** A local model server is asked first whether it's there (the harness itself would try for minutes before saying). */
async function reach(found: CodeRun["found"], signal?: AbortSignal) {
  const how = howOf(found.provider),
    ai = readSettings().ai;
  if (how === "strata") {
    // (Stopped, or serving another model: started with this one first, as a chat's answer would be. The page shows that.)
    await strataReady(found.model, signal).catch((e) => {
      if (signal?.aborted) throw e;
    });
    const ok = await fetch(`${ai.strataUrl}/v1/models`, { signal: AbortSignal.timeout(4000) }).then(
      (r) => r.ok,
      () => false,
    );
    if (!ok)
      throw new Error(
        `Strata isn't answering at ${ai.strataUrl}. Start it (Settings → Local models), then send this again.`,
      );
  }
  if (how === "ollama") {
    await roomFor(found.provider, found.model);
    // (Nothing is loaded by this: without a model named it only says so, in Anthropic's words if it speaks them.)
    const at = found.provider.baseUrl,
      far = found.provider.place === "network";
    const status = await fetch(`${at}/v1/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      signal: AbortSignal.timeout(far ? 10000 : 4000),
    }).then(
      (r) => r.status,
      () => 0,
    );
    if (!status)
      throw new Error(
        far
          ? `${found.provider.name} isn't answering at ${at}. Check that the computer is on and Ollama runs there, then send this again.`
          : `Ollama isn't answering at ${at}. Start it, then send this again.`,
      );
    if (status === 404 || status === 405)
      throw new Error(
        "This Ollama is too old for code mode: it doesn't speak the Anthropic API yet (/v1/messages). Update Ollama, then send this again.",
      );
  }
}

// ---- A step, from a tool call ----------------------------------------------------------------------------------------

/** What a step says: before it's allowed ("Run npm test"), while it runs, once done. */
type Tense = 0 | 1 | 2;
const VERBS: Record<string, [string, string, string]> = {
  run: ["Run", "Running", "Ran"],
  read: ["Read", "Reading", "Read"],
  edit: ["Edit", "Editing", "Edited"],
  write: ["Write", "Writing", "Wrote"],
  grep: ["Search for", "Searching for", "Searched for"],
  glob: ["Look for files named", "Looking for files named", "Looked for files named"],
  fetch: ["Fetch", "Fetching", "Fetched"],
  web: ["Search the web for", "Searching the web for", "Searched the web for"],
  todo: ["Update the to-do list", "Updating the to-do list", "Updated the to-do list"],
  agent: ["Start a helper", "A helper is working", "A helper finished"],
};

/** What the chats working now may reach (scope.ts), by the folder each works in: a project's other folders, and the
 *  files kept from the model. */
const scopes = new Map<string, Scope>();
const scopeAt = (folder: string) => scopes.get(path.resolve(folder).toLowerCase());

/** The tools of code/mcp.ts as the harness names them (the server is given to it as "archmarshal"). */
const OURS = "mcp__archmarshal__";
// (The words that ask for it: code/swarm-words.ts, also read by Sharpen.)
export { asksSwarm };
/** Added to a message that asks for its work to be split among helpers. */
const swarm = (local: boolean, n: number) => `

(From the app: the user asked for this message's work to be split among helpers ("swarm it"). Do it this way. 1. Before anything else, write the request as a to-do list (TodoWrite): one item for each piece that stands by itself, with every detail the user gave for it, in their words. 2. Hand the pieces to helpers with the Task tool${local ? (n > 1 ? `, at most ${n} at once (start them in one message so they run side by side)` : ", one after another (this computer works on one thing at a time)") : ", several in one message where they don't depend on each other"}. A helper knows nothing of this conversation: give each the files it concerns, the exact names, classes and values to use, what to check before it reports (start the app and look at it, for anything that shows), and to report what it changed and what it couldn't do. 3. Don't do those pieces yourself while helpers have them. 4. When they report, check each against the list, finish or fix what's missing, and answer with what was done and what wasn't.)`;

/** Added to a message sent with deep research on. */
const RESEARCH = `

(From the app: the user switched on deep research for this message. Work like this. 1. Look at the files in the folder that bear on the question, only as far as needed to know what matters here: what the project is, the versions and tools it uses, how it does this now. 2. Call deep_research once, with the question and, as context, those facts in a few sentences. It searches the web and takes minutes. 3. Answer from its notes and from the project: what was found, and what it means for this project, naming the files it concerns. Put the number of the source in square brackets after each statement from the web, like [2]. No list of sources at the end: the app shows it. Change no files unless the message asks for it.)`;
/** Archmarshal's own chat tools that keep the look they had as the project's chat tools (an agent's step, the message shown). */
const CHATTING = ["chat_start", "chat_send", "chat_read", "chats_list"];

/** The file the harness keeps its plan in while in plan mode (in its own config folder, not the project). */
const isPlanFile = (file: string | undefined) => !!file && /\/(claude-config|\.claude)\/plans\/[^/]+\.md$/.test(file);

/** What Strata says it's at, in the status line's words ("" when it's only thinking or writing text, which the page
 *  already shows). Reading a long conversation in is the slow part of a step: it says how far it got. */
export function phaseWords(live: any): string {
  if (!live || live.state === "idle") return "";
  const phase = String(live.phase || "");
  const tool = /tool call: *(\w+)/i.exec(phase)?.[1];
  if (tool) return `Writing a ${tool} call`;
  if (
    /prefill|prompt|read/i.test(phase) ||
    (live.prompt_read != null && live.prompt_total && live.prompt_read < live.prompt_total)
  ) {
    const done = Number(live.prompt_read),
      all = Number(live.prompt_total);
    return all > 0 && done >= 0
      ? `Reading the conversation (${Math.round((done / all) * 100)}%)`
      : "Reading the conversation";
  }
  return "";
}

/** The plan file is the harness's own note, not a file of the project: its step doesn't count as a change to the folder
 *  (no file to open, no lines added). */
function notProject(step: CodeStep) {
  step.kind = "other";
  delete step.file;
  delete step.changes;
  delete step.added;
  delete step.removed;
  delete step.line;
}

/** A command without the "cd <the folder> &&" a model likes to put in front (it runs there anyway): for its label. */
function inFolder(folder: string, command: string): string {
  const m = /^cd\s+("([^"]+)"|'([^']+)'|(\S+))\s*(?:&&|;)\s*/.exec(command);
  if (!m) return command;
  // (Git Bash writes a drive as /c/…)
  const same = (p: string) =>
    path.resolve(p.replace(/^\/([a-zA-Z])\//, "$1:/")).toLowerCase() === path.resolve(folder).toLowerCase();
  return same(m[2] || m[3] || m[4]) && command.length > m[0].length ? command.slice(m[0].length) : command;
}

/** How many lines an edit put in and took out: what's left of each side once the lines they share at the start and
 *  the end are set aside. */
function lineCounts(old: string, now: string): { added: number; removed: number } {
  const a = old ? old.split("\n") : [],
    b = now ? now.split("\n") : [];
  let s = 0,
    e = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  return { added: b.length - s - e, removed: a.length - s - e };
}

/** The questions of an AskUserQuestion call, as the page shows them. */
function questionsOf(input: any): CodeQuestion[] {
  return (Array.isArray(input?.questions) ? input.questions : [])
    .filter((q: any) => typeof q?.question === "string")
    .map((q: any): CodeQuestion => ({
      q: q.question,
      ...(typeof q.header === "string" && q.header ? { header: q.header } : {}),
      options: (Array.isArray(q.options) ? q.options : [])
        .filter((o: any) => typeof o?.label === "string")
        .map((o: any) => ({
          label: o.label,
          ...(typeof o.description === "string" && o.description ? { description: o.description } : {}),
        })),
      ...(q.multiSelect ? { multi: true } : {}),
    }));
}

/** Fills a step from the tool's name and what it was called with (which may still be empty: the call is shown as soon
 *  as it starts, before its arguments have all arrived). */
function describe(step: CodeStep, folder: string, input: any, tense: Tense) {
  const i = input && typeof input === "object" ? input : {},
    tool = step.tool;
  const say = (verb: string, what = "") => {
    step.label = `${VERBS[verb][tense]}${what ? ` ${what}` : ""}`;
  };
  // (Relative to the folder; in one of the project's other folders: under that folder's name, with it as `root`.)
  const at = placeOf(scopeAt(folder), folder, i.file_path ?? i.notebook_path ?? i.path),
    file = at?.file;
  if (at?.root) step.root = at.root;
  else delete step.root;
  if (tool === "Bash" || tool === "PowerShell") {
    step.kind = "run";
    if (typeof i.command === "string") step.command = i.command;
    say("run", step.command ? short(inFolder(folder, step.command)) : "a command");
  } else if (tool === "Read") {
    step.kind = "read";
    if (file) step.file = file;
    const from = Number(i.offset) > 0 ? Number(i.offset) : 0,
      n = Number(i.limit) > 0 ? Number(i.limit) : 0;
    if (from) step.line = from;
    say("read", `${file || "a file"}${from || n ? ` (lines ${from || 1}–${n ? (from || 1) + n - 1 : "end"})` : ""}`);
  } else if (tool === "Edit" || tool === "MultiEdit" || tool === "NotebookEdit") {
    step.kind = "edit";
    if (file) step.file = file;
    const edits: any[] =
      tool === "MultiEdit"
        ? Array.isArray(i.edits)
          ? i.edits
          : []
        : tool === "Edit"
          ? [i]
          : [{ old_string: "", new_string: i.new_source }];
    const changes = edits
      .filter((e) => typeof e?.new_string === "string")
      .map((e) => ({ old: String(e.old_string ?? ""), new: String(e.new_string) }));
    if (changes.length) {
      step.changes = changes.map((c) => ({ old: cut(c.old), new: cut(c.new) }));
      step.added = 0;
      step.removed = 0;
      for (const c of changes) {
        const n = lineCounts(c.old, c.new);
        step.added += n.added;
        step.removed += n.removed;
      }
    }
    say("edit", isPlanFile(file) ? "the plan" : file || "a file");
    if (isPlanFile(file)) notProject(step);
  } else if (tool === "Write") {
    step.kind = "write";
    if (file) step.file = file;
    if (typeof i.content === "string") {
      step.changes = [{ old: "", new: cut(i.content) }];
      step.added = i.content ? i.content.replace(/\n$/, "").split("\n").length : 0;
      step.removed = 0;
      step.line = 1;
    }
    say("write", isPlanFile(file) ? "the plan down" : file || "a file");
    if (isPlanFile(file)) notProject(step);
  } else if (tool === "Grep" || tool === "Glob") {
    step.kind = "search";
    if (typeof i.pattern === "string") step.command = i.pattern;
    say(tool === "Grep" ? "grep" : "glob", `“${short(step.command || "…", 60)}”${file ? ` in ${file}` : ""}`);
  } else if (tool === "TodoWrite") {
    step.kind = "todo";
    if (Array.isArray(i.todos))
      step.todos = i.todos
        .filter((t: any) => typeof t?.content === "string")
        .map((t: any) => ({
          text: t.content,
          status: t.status === "completed" || t.status === "in_progress" ? t.status : "pending",
        }));
    say("todo");
  } else if (tool === "WebFetch" || tool === "WebSearch") {
    step.kind = "web";
    const what = tool === "WebFetch" ? i.url : i.query;
    if (typeof what === "string") step.command = what;
    let host = step.command || "a page";
    try {
      if (tool === "WebFetch") host = new URL(host).hostname.replace(/^www\./, "");
    } catch {
      /* as written */
    }
    say(tool === "WebFetch" ? "fetch" : "web", tool === "WebFetch" ? host : `“${short(host, 60)}”`);
  } else if (tool === "Task" || tool === "Agent") {
    step.kind = "agent";
    if (typeof i.description === "string" && i.description) step.name = short(i.description, 80);
    if (typeof i.prompt === "string" && i.prompt) step.prompt = cut(i.prompt, 12_000);
    if (typeof i.subagent_type === "string" && i.subagent_type && i.subagent_type !== "general-purpose")
      step.agent = short(i.subagent_type, 40);
    say("agent", typeof i.description === "string" && i.description ? `(${short(i.description, 60)})` : "");
  } else if (tool === "AskUserQuestion") {
    step.kind = "question";
    const qs = questionsOf(i);
    if (qs.length) step.questions = qs;
    step.label = tense === 2 && qs[0] ? `Asked: ${short(qs[0].q, 70)}` : "Asked you a question";
  } else if (tool.startsWith(`${OURS}browser_`)) {
    // The chat's own browser (code/browser.ts).
    step.kind = "web";
    const name = tool.slice(OURS.length + 8),
      q = (s: unknown, n = 40) => `“${short(String(s), n)}”`;
    let where = typeof i.url === "string" ? i.url : "";
    // (A file: its name. A page: where it is, without the "http://".)
    if (
      /^[a-zA-Z]:[\\/]/.test(where) ||
      /^file:/i.test(where) ||
      (!/^[a-z][a-z0-9+.-]*:\/\//i.test(where) &&
        !/^(localhost|\d+\.\d+\.\d+\.\d+)(:|\/|$)/i.test(where) &&
        /[\\/.]/.test(where) &&
        !/:\d+/.test(where))
    )
      where = decodeURIComponent(where.split(/[\\/]/).pop() || where);
    else
      try {
        const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(where) ? where : `http://${where}`);
        where = `${u.host}${u.pathname === "/" ? "" : u.pathname}`;
      } catch {
        /* as written */
      }
    const words: Record<string, [string, string, string]> = {
      open: [
        `Open ${short(where || "a page", 60)}`,
        `Opening ${short(where || "a page", 60)}`,
        `Opened ${short(where || "a page", 60)}`,
      ],
      screenshot: [
        `Take a picture of the ${i.full === true ? "whole " : ""}page`,
        `Taking a picture of the ${i.full === true ? "whole " : ""}page`,
        `Took a picture of the ${i.full === true ? "whole " : ""}page`,
      ],
      click: ["Click", "Clicking", "Clicked"].map(
        (v) => `${v} ${i.text ? q(i.text) : i.selector ? short(String(i.selector), 40) : "something"}`,
      ) as [string, string, string],
      type: ["Type", "Typing", "Typed"].map(
        (v) => `${v} ${q(i.text ?? "", 30)} into ${short(String(i.selector || "a field"), 30)}`,
      ) as [string, string, string],
      scroll: ["Scroll", "Scrolling", "Scrolled"].map((v) => `${v} the page to ${short(String(i.to ?? "…"), 30)}`) as [
        string,
        string,
        string,
      ],
      text: ["Read the page", "Reading the page", "Read the page"],
      console: ["Look at the page's console", "Looking at the page's console", "Looked at the page's console"],
      viewport: ["Set", "Setting", "Set"].map(
        (v) => `${v} the browser's window to ${Number(i.width) || "?"}×${Number(i.height) || "?"}`,
      ) as [string, string, string],
    };
    step.label = words[name]?.[tense] || name;
    if (typeof i.url === "string" && i.url) step.command = i.url;
  } else if (tool === `${OURS}deep_research`) {
    step.label = ["Research on the web", "Researching on the web", "Researched on the web"][tense];
  } else if (tool.startsWith(`${OURS}loop_`)) {
    // Keep going (shared/loop.ts): what the builder tells the loop.
    step.kind = "other";
    const name = tool.slice(OURS.length + 5),
      said = name === "note" ? i.text : name === "item" ? i.evidence : i.summary;
    // (`_item`: the item's own words, known once the call came back.)
    step.label =
      name === "note"
        ? `${tense === 2 ? "Noted" : "Noting"} ${i.kind === "question" ? "a question for you" : "an assumption"}`
        : name === "item"
          ? `${i.done === true || i.done === "true" ? (tense === 2 ? "Ticked" : "Ticking") : tense === 2 ? "Not met yet" : "Marking as not met"}: ${short(String(i._item || `item ${i.id ?? "?"}`), 70)}`
          : name === "done"
            ? tense === 2
              ? "Says it's done"
              : "Saying it's done"
            : name;
    if (typeof said === "string" && said) step.command = cut(said, 4000);
  } else if (
    tool.startsWith(OURS) &&
    !CHATTING.includes(tool.slice(OURS.length)) &&
    ownLabel(tool.slice(OURS.length), i, tense) !== null
  ) {
    // Archmarshal's own tools (own/tools.ts). (While one asks, its question is `ask`: askStep.)
    step.kind = "other";
    step.label = ownLabel(tool.slice(OURS.length), i, tense)!;
  } else if (tool.startsWith(OURS)) {
    // The other chats (own/chats.ts, which code chats had first): seen, messaged, started, shown as before.
    step.kind = "agent";
    const name = tool.slice(OURS.length),
      title = typeof i.chat === "string" && i.chat ? short(readChat(i.chat)?.title || i.chat, 50) : "";
    const words: Record<string, [string, string, string]> = {
      chat_start: ["Start a chat", "Starting a chat", "Started a chat"],
      chat_send: ["Send a message to", "Sending a message to", "Sent a message to"],
      chat_read: ["Read the answer of", "Reading the answer of", "Read the answer of"],
      chats_list: ["Look for chats", "Looking for chats", "Looked for chats"],
      models_list: ["Look at the models", "Looking at the models", "Looked at the models"],
    };
    const w = words[name];
    step.label = !w
      ? name
      : name === "chat_start"
        ? `${w[tense]}${typeof i.title === "string" && i.title ? `: ${short(i.title, 50)}` : ""}${i.wait === true && tense === 1 ? " (waiting for it)" : ""}`
        : name === "chat_send"
          ? `${w[tense]} ${title || "a chat"}${i.wait === true && tense === 1 ? " (waiting for its answer)" : ""}`
          : name === "chat_read"
            ? `${w[tense]} ${title || "a chat"}`
            : w[tense];
    const said = name === "chat_start" ? (i.message ?? i.task) : name === "chat_send" ? i.message : undefined;
    if (typeof said === "string" && said) step.command = cut(said, 4000);
  } else if (tool === "ExitPlanMode") {
    step.kind = "plan";
    if (typeof i.plan === "string" && i.plan) step.plan = cut(i.plan);
    step.label =
      step.status === "done" ? "Plan approved" : step.status === "denied" ? "Plan sent back" : "Proposed a plan";
  } else {
    step.kind = "other";
    step.label = `${tool}${typeof i.description === "string" && i.description ? `: ${short(i.description, 60)}` : ""}`;
  }
}

/** A helper's report as the harness hands it back, without the harness's own words around it: the note of which
 *  tools it used, the frame that says it's a helper's report (after which every line is indented), and the counts. */
function reportOf(text: string): string {
  let t = text
    .replace(/\n?agentId:[^\n]*(\n<usage>[\s\S]*?<\/usage>)?\s*$/, "")
    .replace(/\n?<usage>[\s\S]*?<\/usage>\s*$/, "");
  const frame = /\[Subagent hand-back\][^\n]*\n/.exec(t);
  if (frame)
    t = t
      .slice(frame.index + frame[0].length)
      .split("\n")
      .map((l) => l.replace(/^ {2}/, ""))
      .join("\n");
  else t = t.replace(/^\s*<tools-used-before-summary>[\s\S]*?<\/tools-used-before-summary>\s*/, "");
  return t.trim() || text.trim();
}

/** What a tool gave back, as text. */
function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((c: any) =>
      c?.type === "text" && typeof c.text === "string" ? c.text : c?.type === "image" ? "[a picture]" : "",
    )
    .filter(Boolean)
    .join("\n");
}

/** What a project's chat is told besides: that it's one of several, how to work with the others, and what the person
 *  wrote for all of them. */
function inProject(chat: Chat): string {
  const project = chat.project ? readProject(chat.project) : null;
  if (!project) return "";
  return `\n\nThis chat is one of several in the user's project "${project.name}"; the others may be working at the same time, each with its own model${chat.place?.kind === "worktree" ? ". You work in a copy of the project of your own (a git worktree on its own branch), so change files only here; the user merges your work later" : ", in the same folder: don't undo changes you didn't make"}. With the archmarshal tools you can see the other chats (chats_list), message one (chat_send) and start a new one as a worker on a self-contained task (chat_start); use them when the user asks for it or when work clearly splits, not for things you can simply do. A message that begins "Message from … (chat …)" comes from another chat, not from the user.${project.instructions?.trim() ? `\n\nThe user's standing instructions for this project:\n${project.instructions.trim().slice(0, 8000)}` : ""}`;
}

// ---- Asking the person -----------------------------------------------------------------------------------------------

/** The steps that are asking, by chat and step: how the person's answer reaches the run that waits for it. */
const waiting = new Map<string, (a: CodeApproval | null) => void>();
const keyOf = (chatId: string, stepId: string) => `${chatId}\n${stepId}`;

/** The turns at work, by chat: how one of Archmarshal's own tools has the person asked in a step (askStep). */
const askers = new Map<string, (name: string, useId: string, question: string) => Promise<boolean | null>>();
/** Asks the person, in the step of that call of one of Archmarshal's own tools (code/mcp.ts), and waits: true only for
 *  their yes. Throws when the chat has no turn at work that made such a call. */
export async function askStep(chatId: string, name: string, useId: string, question: string): Promise<boolean> {
  const ask = askers.get(chatId);
  const said = ask ? await ask(name, useId, question) : null;
  if (said === null)
    throw new Error("The user can't be asked right now (this chat's turn isn't at work), so nothing was done.");
  return said;
}

/** The person's answer to a step that is asking. False: nothing was waiting for it. */
/** The turns at work, by chat: how each is told that its mode changed. */
const modes = new Map<string, (a: CodeAllow) => void>();
/** POST /api/code/mode {chatId, allow}: the mode picked for a chat is kept with it at once (not only with its next
 *  message), so the chat opens in it again; a turn at work follows it where it can. False: no such chat in code mode,
 *  or one that keeps going (its mode is fixed). */
export function setMode(b: any): boolean {
  const a = b?.allow as CodeAllow;
  if (typeof b?.chatId !== "string" || !["ask", "edits", "all", "plan"].includes(a)) return false;
  const live = modes.get(b.chatId);
  if (live) {
    live(a);
    return true;
  }
  const chat = readChat(b.chatId);
  if (!chat?.code || chat.loop || chat.code.allow === "loop") return false;
  if (chat.code.allow !== a) {
    chat.code.allow = a;
    writeChat(chat);
  }
  return true;
}

export function approve(a: CodeApproval): boolean {
  if (!a || typeof a.chatId !== "string" || typeof a.stepId !== "string") return false;
  const answer = waiting.get(keyOf(a.chatId, a.stepId));
  // (Not a step of code mode's: one of Archmarshal's own tools in a plain chat, own/ask.ts. Never "always".)
  if (!answer) return answerOk(a.chatId, a.stepId, a.allow === true);
  const answers: Record<string, string> = {};
  if (a.answers && typeof a.answers === "object")
    for (const [q, v] of Object.entries(a.answers)) if (typeof v === "string") answers[q] = v.slice(0, 4000);
  answer({
    chatId: a.chatId,
    stepId: a.stepId,
    allow: a.allow === true,
    always: a.always === true,
    answers,
    ...(a.then === "edits" || a.then === "ask" ? { then: a.then } : {}),
    ...(typeof a.say === "string" && a.say.trim() ? { say: a.say.trim().slice(0, 4000) } : {}),
  });
  return true;
}

/** "Don't ask again for the like of it", per chat, until the server restarts: a tool; for a command the way it starts
 *  ("npm test"), or that very command. In Keep going and Edit automatically also a program it didn't know (code/policy.ts): from then on
 *  that program is one of the usual ones there (what it's given is still looked at). */
interface Rule {
  tool: string;
  prefix?: string;
  exact?: string;
  program?: string;
}
const allowed = new Map<string, Rule[]>();
const isShell = (tool: string) => tool === "Bash" || tool === "PowerShell";
/** One plain command: nothing chained, piped, redirected or substituted in it (those are always asked). */
const plainCommand = (c: string) => !/[;&|<>`$(){}\r\n]/.test(c);
const starts = (c: string, prefix: string) => c === prefix || c.startsWith(`${prefix} `);

/** The rule an "always" makes of a request. For a command: the start the harness itself suggests ("npm test *"), when
 *  the command is a plain one; that exact command otherwise. */
function ruleOf(q: any): Rule {
  const tool = String(q.tool_name);
  if (!isShell(tool)) return { tool };
  const command = String(q.input?.command || "");
  const hints: any[] = (Array.isArray(q.permission_suggestions) ? q.permission_suggestions : []).flatMap((s: any) =>
    s?.type === "addRules" && Array.isArray(s.rules) ? s.rules : [],
  );
  const hint = hints
    .map((h) =>
      h?.toolName === tool && typeof h.ruleContent === "string" ? /^(.+?)(:| )\*$/.exec(h.ruleContent)?.[1] : undefined,
    )
    .find(Boolean);
  return hint && plainCommand(command) && starts(command, hint) ? { tool, prefix: hint } : { tool, exact: command };
}
function covered(chatId: string, q: any): boolean {
  const tool = String(q.tool_name),
    command = String(q.input?.command || "");
  return (allowed.get(chatId) || []).some(
    (r) =>
      !r.program &&
      r.tool === tool &&
      (!isShell(tool) || r.exact === command || (!!r.prefix && plainCommand(command) && starts(command, r.prefix))),
  );
}

// ---- The run -----------------------------------------------------------------------------------------------------------

/** The session to go on with isn't there (it was made with another model's config, or cleaned away). */
class NoSession extends Error {}

/** Ends the harness and everything it started (on Windows a plain kill leaves the commands it runs). */
function killTree(child: ChildProcessWithoutNullStreams) {
  if (child.exitCode !== null || child.signalCode !== null || !child.pid) return;
  if (process.platform === "win32") {
    try {
      spawn("taskkill", ["/T", "/F", "/PID", String(child.pid)], { windowsHide: true, stdio: "ignore" }).on(
        "error",
        () => child.kill(),
      );
    } catch {
      child.kill();
    }
  } else {
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      child.kill();
    }
  }
}

/** The harnesses running now: ended with the server (a restart while it works would leave them behind, still at it). */
const running = new Set<ChildProcessWithoutNullStreams>();
function endAll() {
  for (const c of running) {
    if (!c.pid || c.exitCode !== null) continue;
    try {
      if (process.platform === "win32")
        spawnSync("taskkill", ["/T", "/F", "/PID", String(c.pid)], {
          windowsHide: true,
          stdio: "ignore",
          timeout: 4000,
        });
      else process.kill(-c.pid, "SIGTERM");
    } catch {
      /* gone already */
    }
  }
  running.clear();
}
process.once("exit", endAll);
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
  process.once(sig, () => {
    endAll();
    process.exit(0);
  });

/** What was said in the chat before the harness came into it (or before its session was lost), for a session that
 *  starts fresh: the summary and the last messages, shortened. */
function earlier(chat: Chat): string {
  const before = chat.history
    .slice(chat.summarized || 0, -1)
    .filter((m) => m.role === "user" || (m.role === "assistant" && m.content.trim()));
  if (!before.length && !chat.summary) return "";
  let said = before
    .map(
      (m) =>
        `[${m.role === "user" ? "User" : "Assistant"}]\n${m.content.length > 3000 ? `${m.content.slice(0, 3000)}…` : m.content}`,
    )
    .join("\n\n");
  if (said.length > 14_000) said = `…${said.slice(-14_000)}`;
  return `${chat.summary ? `Summary of the conversation so far:\n${chat.summary}\n\n` : ""}${said ? `The conversation so far:\n\n${said}\n\n` : ""}The user's message now:\n\n`;
}

/** An error of the harness in plain words. */
function plainError(msg: string, found: CodeRun["found"]): string {
  const how = howOf(found.provider),
    where = how === "plan" ? "Claude" : found.provider.name;
  if (/ECONNREFUSED|Connection error|fetch failed|ENOTFOUND|ETIMEDOUT/i.test(msg))
    return `${where} isn't answering${found.provider.local ? " (is it still running?)" : found.provider.place === "network" ? " (is that computer on?)" : " (is the internet there?)"}: ${short(msg, 200)}`;
  if (/\b401\b|authentication|invalid.*api.?key|\/login/i.test(msg))
    return how === "plan"
      ? "Claude Code isn't signed in. Run “claude” in a terminal once and sign in."
      : `${where} refused the key: ${short(msg, 200)}`;
  return msg.slice(0, 600);
}

/** The harness's tools for a turn, and what it's told besides its own instructions. (Searching the web is done by
 *  Anthropic's servers: only they have it. And in plan mode the harness only starts helpers after a safety check that
 *  its own service does: without it every helper is refused, so there are none.) */
const toolsFor = (allow: CodeAllow, first: boolean, local: boolean) =>
  [...TOOLS, ...(first ? ["WebSearch"] : [])]
    .filter((t) => first || allow !== "plan" || t !== "Task")
    .filter((t) => !local || !NOT_LOCAL.includes(t))
    .filter((t) => allow !== "loop" || (t !== "AskUserQuestion" && t !== "ExitPlanMode"))
    .join(",");
/** Whether the work is checked as a person at the chat wants it (not in Keep going, which checks its own). */
const attendedLocal = (chat: Chat, allow: CodeAllow, local: boolean) => local && allow !== "loop" && !chat.loop;
const systemFor = (chat: Chat, allow: CodeAllow, mcp: boolean, local: boolean, scope: Scope) =>
  SYSTEM +
  (allow === "loop" ? "" : ASKS) +
  (allow === "plan" ? PLAN_LOOKS : "") +
  (mcp ? (attendedLocal(chat, allow, local) ? LOOKS_LOCAL : LOOKS) : "") +
  (local
    ? LOCAL +
      (attendedLocal(chat, allow, local) && allow !== "plan" ? checkWords(chat) : "") +
      (allow === "plan" ? "" : `\n\n${helpersLocal(readSettings().ai.localHelpers).trim()}`)
    : "") +
  inProject(chat) +
  scopeWords(scope, chat.place?.kind === "worktree") +
  (allow === "loop" || chat.loop ? LOOP : "") +
  (chat.quiet ? QUIET : "");

// ---- How full its context is ---------------------------------------------------------------------------------------

/** The harness's own names for what fills the context, in this app's words. */
const PART_NAMES: Record<string, string> = {
  system_prompt: "Instructions",
  system_tools: "Claude Code's tools",
  mcp_tools: "The app's own tools",
  mcp_tools_deferred: "The app's own tools (read when needed)",
  memory_files: "Memory files",
  custom_agents: "Helpers' descriptions",
  skills: "Skills",
  messages: "The conversation",
};
const base = (p: string) => p.split(/[\\/]/).pop() || p;

/** What the harness says of its context (its `get_context_usage`, what its /context shows), as the page shows it: the
 *  budget is where it summarizes by itself. Null when it didn't say. */
export function contextOf(u: any): ContextUse | null {
  const cats: any[] = Array.isArray(u?.categories) ? u.categories : [],
    window = Number(u?.maxTokens) || 0;
  if (!window || !cats.length) return null;
  const n = (x: unknown) => Math.max(0, Math.round(Number(x) || 0));
  const kept = cats.filter((c) => c?.kind === "buffer").reduce((sum, c) => sum + n(c.tokens), 0);
  const budget =
    u.isAutoCompactEnabled !== false && n(u.autoCompactThreshold) > 0
      ? n(u.autoCompactThreshold)
      : Math.max(1, window - kept);
  const b = u.messageBreakdown || {};
  const parts: ContextPart[] = [];
  for (const c of cats) {
    if (c?.kind !== "used" || !n(c.tokens)) continue;
    const id = String(c.id || "");
    const said = n(b.userMessageTokens) + n(b.assistantMessageTokens) + n(b.toolCallTokens) + n(b.toolResultTokens);
    if (id === "messages" && said > 0 && said <= n(c.tokens)) {
      // The conversation, by what it's made of; what the tools returned, by tool.
      const byTool = (Array.isArray(b.toolCallsByType) ? b.toolCallsByType : [])
        .map((t: any) => ({
          name: String(t?.name || "").replace(OURS, ""),
          tokens: n(t?.callTokens) + n(t?.resultTokens),
        }))
        .filter((t: { name: string; tokens: number }) => t.name && t.tokens)
        .sort((x: { tokens: number }, y: { tokens: number }) => y.tokens - x.tokens)
        .slice(0, 8);
      // (What the harness itself puts between the messages: reminders, lists of what there is. Its copy of the
      // instructions is counted with those, not here.)
      const notes = (Array.isArray(b.attachmentsByType) ? b.attachmentsByType : [])
        .map((t: any) => ({ name: String(t?.name || "").replace(/_/g, " "), tokens: n(t?.tokens) }))
        .filter((t: { name: string; tokens: number }) => t.name && t.tokens && t.name !== "prompt snapshot")
        .slice(0, 8);
      const added = Math.min(
        notes.reduce((sum: number, t: { tokens: number }) => sum + t.tokens, 0),
        n(c.tokens) - said,
      );
      for (const [name, tokens, of] of [
        ["Your messages", n(b.userMessageTokens)],
        ["Answers", n(b.assistantMessageTokens)],
        ["Steps (commands, files read, what came back)", n(b.toolCallTokens) + n(b.toolResultTokens), byTool],
        ["Claude Code's notes to the model", added, notes],
        ["The rest of the conversation", n(c.tokens) - said - added],
      ] as [string, number, ContextPart["of"]?][])
        if (tokens) parts.push({ name, tokens, ...(of?.length ? { of } : {}) });
      continue;
    }
    const of =
      id === "memory_files" && Array.isArray(u.memoryFiles)
        ? u.memoryFiles
            .map((f: any) => ({ name: base(String(f?.path || "")), tokens: n(f?.tokens) }))
            .filter((f: { tokens: number }) => f.tokens)
        : id.startsWith("mcp_tools") && Array.isArray(u.mcpTools)
          ? u.mcpTools
              .map((t: any) => ({ name: String(t?.name || "").replace(OURS, ""), tokens: n(t?.tokens) }))
              .filter((t: { tokens: number }) => t.tokens)
              .slice(0, 12)
          : [];
    parts.push({
      name:
        PART_NAMES[id] ||
        (/^mcp.*instructions/i.test(String(c.name)) ? "How to use the app's tools" : String(c.name || id)),
      tokens: n(c.tokens),
      ...(of.length ? { of } : {}),
    });
  }
  return {
    used: n(u.totalTokens) || parts.reduce((sum, p) => sum + p.tokens, 0),
    budget,
    window,
    parts,
    harness: true,
  };
}

/** One start of the harness: resolves when it's through with the turn. */
function once(r: CodeRun, bin: string, resume: string | undefined, pickedUp: (q: Queued) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const { env, args: modelArgs } = pointAt(r.found),
      how = howOf(r.found.provider)!,
      first = how === "plan" || how === "anthropic",
      local = how === "strata" || how === "ollama";
    // Auto ("edits"): with a Claude model, Claude Code's own auto mode, whose safety check runs on Anthropic's servers.
    // Another model can't have that: there the harness's "accept edits" asks about the rest, and that is judged here,
    // by the same rules (code/autocheck.ts).
    const ownAuto = r.allow === "edits" && first;
    // Archmarshal's own tools (code/mcp.ts), by an address made for this run: a browser for every chat, the project's
    // other chats for a chat in a project, the loop's for a chat in Keep going.
    // (Only Anthropic's own servers are known to pass a picture on that stands in a tool's answer: Strata drops it
    // there, while its model reads pictures in a message. For the others the browser's pictures are given to the
    // model as a message of the app's own, queued just before the tool answers so that it arrives with the answer.)
    const mcp = mcpFor(
      r.chat.id,
      r.research,
      first
        ? undefined
        : (p) => {
            if (!closing && !settled)
              say(
                [
                  { type: "image", source: { type: "base64", media_type: p.type, data: p.data } },
                  {
                    type: "text",
                    text: `(From the app, not from the person: this is the picture browser_screenshot just took, ${p.name}. Look at it and go on with what you were doing.)`,
                  },
                ],
                null,
              );
          },
    );
    let mcpFile = "";
    if (mcp) {
      mcpFile = path.join(os.tmpdir(), `archmarshal-mcp-${crypto.randomUUID()}.json`);
      fs.writeFileSync(mcpFile, JSON.stringify({ mcpServers: { archmarshal: { type: "http", url: mcp.url } } }));
    }
    // A project's other folders are the harness's too, and what's kept from the model is refused by its own rules.
    const scope = scopeOf(r.chat, r.folder),
      deny = denySettings(scope);
    scopes.set(path.resolve(r.folder).toLowerCase(), scope);
    let settingsFile = "";
    if (deny) {
      settingsFile = path.join(os.tmpdir(), `archmarshal-settings-${crypto.randomUUID()}.json`);
      fs.writeFileSync(settingsFile, JSON.stringify(deny));
    }
    const args = [
      "-p",
      "--input-format",
      "stream-json",
      "--output-format",
      "stream-json",
      "--verbose",
      "--include-partial-messages",
      "--strict-mcp-config",
      "--replay-user-messages",
      // (Keep going: the harness asks about everything but reading, and what's usual work is decided here, code/policy.ts.
      // Its own "accept edits" would also let through edits in the project's other folders, which aren't the chat's copy.)
      "--permission-prompt-tool",
      "stdio",
      "--permission-mode",
      r.allow === "all"
        ? "bypassPermissions"
        : ownAuto
          ? "auto"
          : r.allow === "edits"
            ? "acceptEdits"
            : r.allow === "plan"
              ? "plan"
              : "default",
      // (Searching the web is done by Anthropic's servers: only they have it.)
      // (And in plan mode the harness only starts helpers after a safety check that its own service does: without it
      // every helper is refused, so there are none.)
      "--tools",
      toolsFor(r.allow, first, local),
      "--append-system-prompt",
      systemFor(r.chat, r.allow, !!mcp, local, scope),
      ...modelArgs,
      ...(mcpFile ? ["--mcp-config", mcpFile] : []),
      ...scope.extras.flatMap((e) => ["--add-dir", e.path]),
      ...(settingsFile ? ["--settings", settingsFile] : []),
      ...(resume ? ["--resume", resume] : []),
      // (A copy of the session, cut after an earlier answer: an earlier message sent anew, a chat continued in a new one.)
      ...(resume && r.chat.code?.fork
        ? ["--fork-session", ...(r.chat.code.fork.at ? ["--resume-session-at", r.chat.code.fork.at] : [])]
        : []),
    ];
    let child: ChildProcessWithoutNullStreams;
    const forget = () => {
      mcp?.done();
      if (mcpFile) fs.rm(mcpFile, () => {});
      if (settingsFile) fs.rm(settingsFile, () => {});
    };
    try {
      child = spawn(bin, args, { cwd: r.folder, windowsHide: true, env, detached: process.platform !== "win32" });
    } catch (e) {
      forget();
      return reject(new Error(`Claude Code couldn't be started: ${(e as Error).message}`));
    }

    let buf = "",
      stderr = "",
      result: any = null,
      settled = false,
      gap = false,
      endTimer: NodeJS.Timeout | undefined;
    /** The steps of this run by the tool call's id; when each started; the calls of the message being streamed by their place in it. */
    const steps = new Map<string, CodeStep>(),
      began = new Map<string, number>(),
      inputs = new Map<string, any>(),
      streamed = new Set<string>(),
      asked = new Set<string>();
    const write = (o: object) => {
      try {
        child.stdin.write(`${JSON.stringify(o)}\n`);
      } catch {
        /* it's gone */
      }
    };
    const show = (step: CodeStep) => r.send({ type: "code", part: step });
    // How fast it writes, said once a second while it does: Strata's own count when it's Strata, else what streamed in
    // (about four characters a token).
    // Between two requests to the model (a step runs) the last speed stays: it says how fast the model is, not that it
    // has stopped. A request that was over before it could be watched still counts, by what Strata measured of it.
    let chars = 0,
      lastRate = -1,
      lastDoing = "",
      lastSlow = "",
      progress = -1,
      stillFor = 0,
      lastElapsed = 0,
      lastRequest: string | null = null;
    const rateTimer = setInterval(async () => {
      let tokS = chars >= 40 ? Math.round(chars / 4) : 0,
        doing = "",
        slow = "";
      chars = 0;
      if (how === "strata") {
        const m: any = await fetch(`${readSettings().ai.strataUrl}/metrics`, { signal: AbortSignal.timeout(800) }).then(
          (x) => x.json(),
          () => null,
        );
        const live = m?.live,
          req = Array.isArray(m?.requests) ? m.requests[0] : null;
        tokS = 0;
        doing = phaseWords(live);
        // Stuck: one request gets nowhere. Slow is not stuck (slow shows as the speed beside the time), and neither is
        // thinking, or a row of short requests with steps between them: the hint comes only when what it has read and
        // written for the request it is on hasn't changed for 60 s on end, or when it has been on one request for
        // 4 minutes without saying how far it is. A restart lays it out anew.
        const busy = live && live.state !== "idle",
          got = (Number(live?.prompt_read) || 0) + (Number(live?.generated) || 0),
          elapsed = Number(live?.elapsed_s) || 0;
        // (While it reads, Strata doesn't always say how far it got: then only the 4 minutes count.)
        const seen = live?.prompt_read != null || Number(live?.generated) > 0;
        // (Another request, known by its clock starting again or its counts differing: the wait starts again with it.
        // Counting on from the request before made a turn of many short steps look stuck.)
        if (!busy || elapsed < lastElapsed || got !== progress) {
          progress = busy ? got : -1;
          stillFor = 0;
        } else if (seen) stillFor++;
        lastElapsed = busy ? elapsed : 0;
        const silent = busy && !seen && elapsed > 240;
        if (stillFor >= 60 || silent)
          slow =
            live.state === "reading" || !(Number(live.generated) > 0)
              ? `It has been reading the conversation for ${Math.round(Number(live.elapsed_s) || 0)} s without getting further.`
              : `It hasn't written a word for ${stillFor} s.`;
        if (live && live.state !== "idle" && Number(live.generated) >= 16 && Number(live.tok_s) > 0)
          tokS = Math.round(Number(live.tok_s));
        else if (req?.id && lastRequest !== null && req.id !== lastRequest && Number(req.output_tokens) >= 16)
          tokS = Math.round(Number(req.decode_tok_s) || 0);
        lastRequest = req?.id || "";
      }
      if (settled) return;
      // (Its turn is through, and it waits for what runs in the background.)
      if (idle && bg.length)
        doing = bg.length === 1 ? `In the background: ${bg[0].description}` : `${bg.length} tasks in the background`;
      if ((tokS > 0 && tokS !== lastRate) || doing !== lastDoing || slow !== lastSlow) {
        if (tokS > 0) lastRate = tokS;
        lastDoing = doing;
        lastSlow = slow;
        r.send({ type: "rate", tokS: lastRate > 0 ? lastRate : 0, doing, ...(slow ? { slow } : {}) });
      }
    }, 1000);

    // Messages to the harness: each is written with an id of its own, and the harness says (by writing it back) when
    // the model gets it; until then it waits in the harness's own queue, from which it can still be taken back. The
    // first is the turn's; the others are what the person sends meanwhile. A result ends the run only when nothing
    // waits any more: otherwise the harness goes straight on with what does, and so does the answer.
    const sent = new Map<string, Queued | null>(),
      untaken = new Set<string>(),
      asks = new Map<string, (r: any) => void>();
    // Jobs it runs in the background (a command or a helper started with run_in_background), as it lists them. While
    // there are any, the run stays open after a turn's result, as Claude Code's own terminal does: when one finishes,
    // the harness starts a turn by itself to take it up, and its words go on in the same answer. Closing the input
    // instead ended the harness and every job with it.
    let bg: { id: string; description: string }[] = [],
      bgQuiet: NodeJS.Timeout | undefined;
    let closing = false,
      idle = false,
      interrupted = false,
      lastUsed = 0,
      countedAt = 0,
      counting = false,
      misses = 0,
      again: NodeJS.Timeout | undefined;
    // A model on this computer is watched for going round in circles (code/circles.ts), through the harness's hooks:
    // what it was told, by the tool call it was told at; and why its turn was stopped, when it was.
    const watch = local ? circles(r.text, attendedLocal(r.chat, r.allow, local)) : null,
      nudged = new Map<string, Nudge>();
    // In plan mode its commands are judged here, through the same hooks, before the harness's own plan mode looks at
    // them: what only reads runs, the rest is refused with why (code/policy.ts, judgeLook). The harness's own judgement
    // of a command it doesn't see as reading needs a safety check on Anthropic's servers: with any other model it
    // refused every such command, so a plan couldn't even list another project's folder.
    const planHooks = r.allow === "plan";
    let circled = "";
    const say = (content: object[], q: Queued | null) => {
      const uuid = crypto.randomUUID();
      sent.set(uuid, q);
      untaken.add(uuid);
      write({ type: "user", message: { role: "user", content }, uuid });
    };
    const pictures = (images: { type: string; data: string }[] | undefined) =>
      (images || []).map((i) => ({ type: "image", source: { type: "base64", media_type: i.type, data: i.data } }));
    /** Asks the harness something about itself; its answer, or null when none comes. */
    const control = (request: object, wait = 5000): Promise<any> =>
      new Promise((answer) => {
        const id = crypto.randomUUID();
        const timer = setTimeout(() => {
          asks.delete(id);
          answer(null);
        }, wait);
        asks.set(id, (said) => {
          clearTimeout(timer);
          asks.delete(id);
          answer(said);
        });
        write({ type: "control_request", request_id: id, request });
      });
    /** What fills the context, counted again while the turn works (after a step or an answer, every few seconds at
     *  most), so the parts keep up with the total instead of waiting for the turn's end. A harness that doesn't answer
     *  while it works isn't asked a third time. */
    const recount = () => {
      if (counting || misses >= 2 || idle || closing || settled || !r.chat.code?.context) return;
      // (Too soon after the last: once more when the wait is over, so what came last is counted too.)
      const wait = countedAt + 2500 - Date.now();
      if (wait > 0) {
        again ||= setTimeout(() => {
          again = undefined;
          recount();
        }, wait);
        return;
      }
      counting = true;
      countedAt = Date.now();
      void control({ subtype: "get_context_usage" }, 10_000).then((u) => {
        counting = false;
        const c = contextOf(u);
        if (!c) {
          if (!settled && !idle) misses++;
          return;
        }
        misses = 0;
        // (The turn ended meanwhile: its own count, asked after this one, is the one that stays.)
        if (!r.chat.code || settled || idle) return;
        r.chat.code.context = c;
        lastUsed = c.used;
        r.send({ type: "context", context: c });
      });
    };
    /** The mode changed while the turn works (POST /api/code/mode): kept with the chat, and followed from the next step
     *  on where that can be done (between asking, auto and bypass; plan mode and Keep going were set up as the turn
     *  started, so those apply from the next message). */
    const remode = (a: CodeAllow) => {
      if (settled) return;
      const plain = (x: CodeAllow) => x === "ask" || x === "edits" || x === "all";
      if (plain(a) && plain(r.allow) && a !== r.allow) {
        r.allow = a;
        // (Bypass is decided here, for every step it asks about; the other two are the harness's own modes.)
        if (a !== "all")
          void control({
            subtype: "set_permission_mode",
            mode: a === "edits" ? (first ? "auto" : "acceptEdits") : "default",
          });
      }
      if (r.chat.code && r.chat.code.allow !== "loop") {
        r.chat.code.allow = a;
        r.save();
      }
    };
    modes.set(r.chat.id, remode);
    /** One of Archmarshal's own tools asks the person (own/tools.ts, through mcp.ts): the step of its call asks, with the
     *  question as its words, whatever the mode (Bypass too), and once (no "Always allow"). Null: no such step here. */
    const askOwn = async (name: string, useId: string, question: string): Promise<boolean | null> => {
      const tool = `${OURS}${name}`,
        step =
          (useId && steps.get(useId)?.tool === tool ? steps.get(useId) : undefined) ||
          [...steps.values()].reverse().find((s) => s.tool === tool && s.status === "running");
      if (!step || settled) return null;
      step.status = "asking";
      step.once = true;
      step.ask = question;
      describe(step, r.folder, inputs.get(step.id), 0);
      show(step);
      r.save();
      asked.add(step.id);
      const said = await new Promise<CodeApproval | null>((answer) => waiting.set(keyOf(r.chat.id, step.id), answer));
      waiting.delete(keyOf(r.chat.id, step.id));
      asked.delete(step.id);
      if (settled) return null;
      step.status = said?.allow ? "running" : "denied";
      delete step.ask;
      if (said?.allow) began.set(step.id, Date.now());
      describe(step, r.folder, inputs.get(step.id), step.status === "running" ? 1 : 0);
      show(step);
      r.save();
      return !!said?.allow;
    };
    askers.set(r.chat.id, askOwn);
    /** The turn is through and nothing waits: the input is closed so the harness ends (and it's ended if it doesn't). */
    const end = () => {
      if (closing) return;
      closing = true;
      r.inbox?.close();
      try {
        child.stdin.end();
      } catch {
        /* gone */
      }
      endTimer = setTimeout(() => killTree(child), 10_000);
    };
    r.inbox?.open(
      (q) => {
        if (closing || settled) return false;
        say([...pictures(q.images), { type: "text", text: q.text }], q);
        return true;
      },
      async (id) => {
        const uuid = [...untaken].find((u) => sent.get(u)?.id === id);
        if (!uuid) return false;
        const said = await control({ subtype: "cancel_async_message", message_uuid: uuid });
        if (said?.cancelled !== true || !untaken.has(uuid)) return false;
        untaken.delete(uuid);
        // (It was all that kept the run open.)
        if (idle && !untaken.size && !bg.length) end();
        return true;
      },
      () => {
        // "Send now": what the model is writing or running is cut off (the harness's own interrupt, which leaves its
        // session whole), and it goes on with what waits. A step that was asking is no longer asked.
        interrupted = true;
        for (const id of asked) waiting.get(keyOf(r.chat.id, id))?.(null);
        void control({ subtype: "interrupt" });
      },
    );
    /** Steps that were cut off (by "send now"): they got no result, or one that says the person didn't want it. */
    const cutOff = () => {
      for (const st of steps.values())
        if (st.status === "running" || st.status === "asking") {
          st.status = "error";
          st.note = "Stopped";
          show(st);
        }
    };

    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      r.inbox?.close();
      for (const answer of [...asks.values()]) answer(null);
      clearTimeout(endTimer);
      clearTimeout(again);
      clearTimeout(bgQuiet);
      clearInterval(rateTimer);
      forget();
      if (modes.get(r.chat.id) === remode) modes.delete(r.chat.id);
      if (askers.get(r.chat.id) === askOwn) askers.delete(r.chat.id);
      r.signal.removeEventListener("abort", stop);
      for (const id of asked) waiting.get(keyOf(r.chat.id, id))?.(null);
      // Whatever didn't get its result: stopped, or left behind by a harness that ended early.
      for (const s of steps.values())
        if (s.status === "running" || s.status === "asking") {
          s.status = "error";
          s.note = r.signal.aborted ? "Stopped" : "Didn't finish";
          show(s);
        }
      if (err) reject(err);
      else resolve();
    };
    running.add(child);
    child.once("close", () => running.delete(child));
    const stop = () => {
      killTree(child);
      finish(new Error("Cancelled"));
    };
    if (r.signal.aborted) return stop();
    r.signal.addEventListener("abort", stop);

    /** The step of a tool call: the one there is, or a new one at the end of the answer. */
    const stepOf = (id: string, tool: string, input: any, parent?: unknown): CodeStep => {
      let step = steps.get(id);
      if (!step) {
        step = {
          type: "code",
          id,
          tool,
          kind: "other",
          label: tool,
          status: "running",
          ...(typeof parent === "string" && parent ? { parent } : {}),
        };
        steps.set(id, step);
        began.set(id, Date.now());
        r.parts.push(step);
      }
      // (The call is first seen as it starts, with nothing in it yet: what it's called with comes after.)
      if (input && typeof input === "object" && Object.keys(input).length) inputs.set(id, input);
      else input = inputs.get(id);
      describe(
        step,
        r.folder,
        input,
        step.status === "running" ? 1 : step.status === "done" || step.status === "error" ? 2 : 0,
      );
      return step;
    };

    /** The harness asks whether a tool may run, or the model asks the person something. */
    const ask = async (ev: any) => {
      const q = ev.request,
        id = String(q.tool_use_id || `ask-${ev.request_id}`),
        tool = String(q.tool_name || "");
      const reply = (response: object) =>
        write({ type: "control_response", response: { subtype: "success", request_id: ev.request_id, response } });
      const step = stepOf(id, tool, q.input);
      const question = tool === "AskUserQuestion",
        plan = tool === "ExitPlanMode";
      // (The project's own chats are the person's own app, and every call shows as a step: never asked.)
      if (tool.startsWith(OURS)) {
        show(stepOf(id, tool, q.input));
        return reply({ behavior: "allow", updatedInput: q.input || {} });
      }
      // A file that's kept from the model (the project's settings): refused, whatever is allowed otherwise.
      if (!question && !plan && namesHidden(scope, q.input)) {
        step.status = "denied";
        step.note = "Private file";
        show(step);
        r.save();
        return reply({
          behavior: "deny",
          message:
            "This file is kept from you by the user's settings for this project. Don't try to get at it another way: work without it, and say so if something can't be done without it.",
        });
      }
      // (A command that names such a file is always asked, even where commands like it were allowed for good.)
      const names = !question && !plan && isShell(tool) && commandNamesHidden(scope, q.input?.command);
      if (!question && !plan && !names && (r.allow === "all" || covered(r.chat.id, q))) {
        show(step);
        return reply({ behavior: "allow", updatedInput: q.input || {} });
      }
      // Keep going: the usual work in its own copy goes ahead; what reaches further is asked, with why (code/policy.ts).
      // Auto with a Claude model: Claude Code's own auto mode judged it already, and what it asks reaches the person.
      // Auto with another model: the same reading, looser, as the person is there (the harness's own "accept edits"
      // would ask for nearly every command); what it would ask is then judged by the model, by auto mode's rules.
      const verdict =
        (r.allow === "loop" || (r.allow === "edits" && !first)) && !question && !plan && !names
          ? judge(tool, q.input, {
              cwd: r.folder,
              roots: scope.roots,
              hidden: (f) => hidden(scope, f),
              temp: os.tmpdir(),
              trusted: (allowed.get(r.chat.id) || []).flatMap((a) => (a.program ? [a.program] : [])),
              ...(r.allow === "edits"
                ? { attended: true, writable: [r.folder, ...scope.extras.map((e) => e.path)] }
                : {}),
            })
          : null;
      if (verdict && "allow" in verdict) {
        show(step);
        return reply({ behavior: "allow", updatedInput: q.input || {} });
      }
      let blocked = "";
      if (verdict && r.allow === "edits") {
        step.note = "Auto mode's safety check is looking at it";
        show(step);
        const check = await autoCheck({
          provider: r.found.provider,
          model: r.found.model,
          signal: r.signal,
          request: r.text,
          folder: r.folder,
          why: verdict.ask,
          tool,
          input: q.input,
        });
        if (settled) return;
        delete step.note;
        if (check?.allow) {
          show(step);
          return reply({ behavior: "allow", updatedInput: q.input || {} });
        }
        if (check) blocked = check.reason;
      }
      step.status = "asking";
      describe(step, r.folder, q.input, 0);
      if (names) step.note = "It names a file that's kept from the model (the project's settings)";
      else if (blocked) step.note = short(`Auto mode's check: ${blocked}`, 240);
      else if (verdict) step.note = short(verdict.ask, 240);
      else if (!question && !plan && typeof q.decision_reason === "string" && q.decision_reason)
        step.note = short(q.decision_reason, 200);
      else delete step.note;
      show(step);
      r.save();
      asked.add(id);
      const said = await new Promise<CodeApproval | null>((answer) => waiting.set(keyOf(r.chat.id, id), answer));
      waiting.delete(keyOf(r.chat.id, id));
      asked.delete(id);
      if (settled) return;
      if (!said) {
        if (interrupted && step.status === "asking") {
          step.status = "error";
          step.note = "Stopped";
          show(step);
          r.save();
        }
        return;
      }
      delete step.note;
      if (question) {
        if (said.allow && said.answers && Object.keys(said.answers).length) {
          step.answers = said.answers;
          step.status = "done";
          describe(step, r.folder, q.input, 2);
          reply({ behavior: "allow", updatedInput: { ...(q.input || {}), answers: said.answers } });
        } else {
          step.status = "denied";
          reply({
            behavior: "deny",
            message:
              "The person chose not to answer this question. Go on with your best judgement, or say what you need to know.",
          });
        }
      } else if (plan) {
        if (said.allow) {
          // Approved: the harness leaves plan mode for the mode the person picked (said in the same answer, as its own
          // "allow and switch to…" does), and the chat keeps that mode.
          const next: CodeAllow = said.then === "edits" ? "edits" : "ask";
          step.status = "done";
          reply({
            behavior: "allow",
            updatedInput: q.input || {},
            updatedPermissions: [
              {
                type: "setMode",
                mode: next === "edits" ? (first ? "auto" : "acceptEdits") : "default",
                destination: "session",
              },
            ],
          });
          r.allow = next;
          if (r.chat.code) r.chat.code.allow = next;
        } else {
          step.status = "denied";
          reply({
            behavior: "deny",
            message: said.say
              ? `The user wants changes to the plan: ${said.say}\nStay in plan mode: change the plan accordingly and propose it again.`
              : "The user didn't approve this plan. Stay in plan mode and keep planning: ask them what they'd like changed if that isn't clear.",
          });
        }
        describe(step, r.folder, q.input, 0);
      } else if (said.allow) {
        if (said.always && !names)
          allowed.set(
            r.chat.id,
            [
              ...(allowed.get(r.chat.id) || []),
              verdict && "program" in verdict && verdict.program ? { tool, program: verdict.program } : ruleOf(q),
            ].slice(-200),
          );
        step.status = "running";
        began.set(id, Date.now());
        describe(step, r.folder, q.input, 1);
        reply({ behavior: "allow", updatedInput: q.input || {} });
      } else {
        step.status = "denied";
        reply({
          behavior: "deny",
          message: `The person said no to this${said.say ? `, and wrote: ${said.say}\n` : ". "}Don't try to get it done another way: go on without it, or ask them what they'd like instead.`,
        });
      }
      show(step);
      r.save();
    };

    /** A tool's result: its step is done. */
    const done = (block: any, extra: any) => {
      const id = String(block.tool_use_id || ""),
        step = steps.get(id);
      if (!step) return;
      const text = resultText(block.content),
        ms = Date.now() - (began.get(id) || Date.now());
      if (step.kind === "question" || step.kind === "plan") {
        if (step.status !== "done") step.status = "denied";
        describe(step, r.folder, inputs.get(id), 0);
        step.ms = ms;
        show(step);
        r.save();
        return;
      }
      if (step.status !== "denied") {
        step.status = block.is_error ? "error" : "done";
        step.output = cut(text);
        // A helper: its report alone (without the harness's frame around it and its counts after it), and what it used.
        if (step.tool === "Task" || step.tool === "Agent") {
          const used = Number(/subagent_tokens:\s*(\d+)/.exec(text)?.[1] ?? extra?.totalTokens) || 0;
          if (used) step.tokens = used;
          if (!block.is_error) step.output = cut(reportOf(text));
        }
        // (Refused by the harness's own rules: a file the project keeps from the model.)
        if (block.is_error && /denied by your permission settings/i.test(text) && scope.hide.length) {
          step.status = "denied";
          step.note = "Private file";
        } else if (block.is_error && interrupted) step.note = "Stopped";
        else if (block.is_error)
          step.note = short(
            text
              .replace(/^Error:\s*/i, "")
              .split("\n")
              .find((l) => l.trim()) || "",
            200,
          );
        else delete step.note;
        // (Refused, or followed by a word, for going round in circles: said on the step.)
        const told = nudged.get(id);
        // (A step that failed keeps what went wrong before it.)
        if (told) {
          step.note =
            !told.deny && step.status === "error" && step.note
              ? `${step.note.replace(/[.\s]+$/, "")}. ${told.note}`
              : told.note;
          if (told.deny) {
            step.status = "denied";
            step.circled = true;
            delete step.output;
          }
        }
        // What the harness itself says of it: where a read began, where an edit landed.
        if (extra && typeof extra === "object") {
          if (step.kind === "read" && extra.file?.startLine > 0) step.line = extra.file.startLine;
          const hunk =
            (step.kind === "edit" || step.kind === "write") && Array.isArray(extra.structuredPatch)
              ? extra.structuredPatch[0]
              : null;
          if (hunk && Array.isArray(hunk.lines) && hunk.newStart > 0) {
            // (The first line that changed: after the lines of the hunk that only stand around it.)
            const first = hunk.lines.findIndex(
              (l: unknown) => typeof l === "string" && (l.startsWith("+") || l.startsWith("-")),
            );
            step.line = hunk.newStart + Math.max(0, first);
            if (step.kind === "write") {
              const all: string[] = extra.structuredPatch.flatMap((h: any) => (Array.isArray(h?.lines) ? h.lines : []));
              step.added = all.filter((l) => l.startsWith("+")).length;
              step.removed = all.filter((l) => l.startsWith("-")).length;
            }
          } else if (
            step.kind === "edit" &&
            typeof extra.originalFile === "string" &&
            typeof extra.oldString === "string" &&
            extra.oldString
          ) {
            const at = extra.originalFile.replace(/\r\n/g, "\n").indexOf(extra.oldString.replace(/\r\n/g, "\n"));
            if (at >= 0) step.line = extra.originalFile.replace(/\r\n/g, "\n").slice(0, at).split("\n").length;
          }
        }
        // The browser's picture: the name it was kept under, for the step to show. A ticked item: its own words.
        const kept =
          step.tool === `${OURS}browser_screenshot` ? /\(kept as ([\w-]+\.png)\)/.exec(text)?.[1] : undefined;
        if (kept) step.shot = kept;
        // What one of Archmarshal's own tools made (a project): the step offers to open it.
        const made =
          step.tool.startsWith(OURS) && !block.is_error ? takeMade(r.chat.id, step.tool.slice(OURS.length)) : undefined;
        if (made) step.made = made;
        const item = step.tool === `${OURS}loop_item` ? /^Noted for “(.+?)”: you say/.exec(text)?.[1] : undefined;
        if (item) inputs.set(id, { ...inputs.get(id), _item: item });
        const input =
          step.kind === "read" && extra?.file?.numLines > 0 && extra.file.totalLines > extra.file.numLines
            ? { ...inputs.get(id), offset: extra.file.startLine, limit: extra.file.numLines }
            : null;
        describe(step, r.folder, input || inputs.get(id), 2);
      }
      step.ms = ms;
      show(step);
      r.save();
    };
    /** Plan mode: whether a command may run. What names a file kept from the model is refused as it is in every mode. */
    const planLook = (tool: string, input: any): { deny?: string } => {
      if (commandNamesHidden(scope, input?.command))
        return {
          deny: "This command names a file that's kept from you by the user's settings for this project. Don't try to get at it another way: work without it, and say so if something can't be done without it.",
        };
      const no = judgeLook(tool, input, {
        cwd: r.folder,
        roots: scope.roots,
        hidden: (f) => hidden(scope, f),
        temp: os.tmpdir(),
      });
      return no ? { deny: no } : {};
    };
    /** The harness's hooks, asked before and after each tool call (set up below for a model on this computer, and for
     *  any model in plan mode): a call that goes round in circles is refused, or followed by a word to the model; past
     *  the last word, the turn ends. In plan mode a command is allowed or refused by what it does (planLook). */
    const hook = (ev: any) => {
      const i = ev.request?.input || {},
        event = String(i.hook_event_name || ""),
        tool = String(i.tool_name || ""),
        id = String(i.tool_use_id || ev.request?.tool_use_id || "");
      // (A helper's calls are watched apart from the main conversation's.)
      const who = String(i.agent_id || "");
      const told =
        !watch || settled
          ? null
          : event === "PreToolUse"
            ? watch.before(tool, i.tool_input, who)
            : event === "PostToolUse" || event === "PostToolUseFailure"
              ? watch.after(tool, i.tool_input, event === "PostToolUseFailure", who)
              : null;
      // Plan mode (still: an approved plan ends it): a command that only reads runs; another is refused, with why.
      const look =
        r.allow === "plan" && event === "PreToolUse" && isShell(tool) && !settled ? planLook(tool, i.tool_input) : null;
      const decide = (decision: "allow" | "deny", reason: string) => ({
        hookSpecificOutput: { hookEventName: event, permissionDecision: decision, permissionDecisionReason: reason },
      });
      const answer =
        event === "PreToolUse" && told?.deny
          ? decide("deny", told.say)
          : look
            ? decide(look.deny ? "deny" : "allow", look.deny || "Plan mode: it only reads.")
            : !told
              ? {}
              : event === "PreToolUse"
                ? {}
                : { hookSpecificOutput: { hookEventName: event, additionalContext: told.say } };
      write({
        type: "control_response",
        response: { subtype: "success", request_id: ev.request_id, response: answer },
      });
      if (!told) return;
      if (id) nudged.set(id, told);
      if (told.stop && !circled) {
        circled =
          "It kept going round in circles after being told to answer with what it had, so its turn was stopped. What it did is above; send a message to go on, or say more precisely what you need.";
        void control({ subtype: "interrupt" });
      }
    };

    const line = (text: string) => {
      let ev: any;
      try {
        ev = JSON.parse(text);
      } catch {
        return;
      }
      if (ev.type === "system" && ev.subtype === "background_tasks_changed") {
        bg = (Array.isArray(ev.tasks) ? ev.tasks : []).map((t: any) => ({
          id: String(t.task_id || ""),
          description: String(t.description || "a background task"),
        }));
        clearTimeout(bgQuiet);
        // (The last one finished: its turn should start now. If none does, the run ends after a while all the same.)
        if (!bg.length && idle)
          bgQuiet = setTimeout(() => {
            if (idle && !untaken.size && !bg.length) end();
          }, 30_000);
      } else if (ev.type === "system" && ev.subtype === "task_notification") {
        // (A job finished: the harness takes it up in a turn of its own, which is under way from here.)
        idle = false;
        clearTimeout(bgQuiet);
      } else if (ev.type === "system" && ev.subtype === "init") {
        if (typeof ev.session_id === "string") {
          r.chat.code = {
            folder: r.folder,
            allow: r.allow,
            session: ev.session_id,
            ...(r.chat.code?.context ? { context: r.chat.code.context } : {}),
          };
          r.save();
        }
        // (Its first turn: how much it reads at once is asked now, so the ring is there while it works.)
        if (!r.chat.code?.context)
          void control({ subtype: "get_context_usage" }, 10_000).then((u) => {
            const c = contextOf(u);
            if (c && r.chat.code && !r.chat.code.context && !settled) {
              r.chat.code.context = c;
              r.send({ type: "context", context: c });
            }
          });
      } else if (ev.type === "stream_event") {
        const e = ev.event || {},
          own = !ev.parent_tool_use_id;
        // (A helper's own words aren't the answer: what it found comes back as its step's result.)
        if (e.type === "message_start" && own) {
          if (e.message?.id) streamed.add(e.message.id);
          gap = true;
        } else if (e.type === "content_block_start" && e.content_block?.type === "tool_use")
          show(
            stepOf(
              String(e.content_block.id),
              String(e.content_block.name),
              e.content_block.input,
              ev.parent_tool_use_id,
            ),
          );
        else if (e.type === "content_block_delta" && own) {
          const d = e.delta || {};
          chars += String(d.thinking || d.text || d.partial_json || "").length;
          if (d.type === "thinking_delta" && d.thinking) r.grow("thinking", d.thinking);
          if (d.type === "text_delta" && d.text) {
            // (Text after a pause for another request to the model, with no step in between: a new paragraph.)
            const last = r.parts.at(-1);
            r.grow("text", gap && last?.type === "text" && last.text.trim() ? `\n\n${d.text}` : d.text);
            gap = false;
          }
        }
      } else if (ev.type === "assistant") {
        // How much it read for this answer: the ring fills while it works (the parts are counted when the turn ends).
        const use = ev.message?.usage,
          was = r.chat.code?.context;
        // (Where this answer is in the session, so the conversation can go on from it later: CodeState.fork.)
        const reply = r.chat.messages.at(-1);
        if (
          !ev.parent_tool_use_id &&
          typeof ev.uuid === "string" &&
          r.chat.code?.session &&
          reply?.role === "assistant"
        )
          reply.resume = { session: r.chat.code.session, at: ev.uuid };
        if (use && was && !ev.parent_tool_use_id && ev.message?.model !== "<synthetic>") {
          const used =
            (Number(use.input_tokens) || 0) +
            (Number(use.cache_read_input_tokens) || 0) +
            (Number(use.cache_creation_input_tokens) || 0) +
            (Number(use.output_tokens) || 0);
          if (used > 0 && Math.abs(used - lastUsed) > was.budget / 200) {
            lastUsed = used;
            r.send({ type: "context", context: { ...was, used } });
          }
          recount();
        }
        for (const b of ev.message?.content || []) {
          if (b?.type === "tool_use") show(stepOf(String(b.id), String(b.name), b.input, ev.parent_tool_use_id));
          // (Not streamed, as some servers do: the text as a whole.)
          else if (
            b?.type === "text" &&
            b.text &&
            !ev.parent_tool_use_id &&
            !streamed.has(ev.message?.id) &&
            ev.message?.model !== "<synthetic>"
          )
            r.grow("text", b.text);
        }
      } else if (ev.type === "user" && ev.isReplay) {
        // The harness has given the model one of our messages: one the person sent meanwhile shows in the answer here.
        const uuid = String(ev.uuid || ""),
          q = sent.get(uuid);
        untaken.delete(uuid);
        idle = false;
        if (interrupted) {
          cutOff();
          interrupted = false;
        }
        if (q) {
          pickedUp(q);
          gap = false;
        }
      } else if (ev.type === "control_response") {
        asks.get(String(ev.response?.request_id || ""))?.(
          ev.response?.subtype === "success" ? (ev.response.response ?? {}) : null,
        );
      } else if (ev.type === "user") {
        const blocks = Array.isArray(ev.message?.content) ? ev.message.content : [];
        const results = blocks.filter((b: any) => b?.type === "tool_result");
        for (const b of results) done(b, results.length === 1 ? ev.tool_use_result : null);
        if (results.length && !ev.parent_tool_use_id) recount();
      } else if (ev.type === "control_request") {
        if (ev.request?.subtype === "can_use_tool") void ask(ev);
        else if (ev.request?.subtype === "hook_callback" && (watch || planHooks)) hook(ev);
        else
          write({
            type: "control_response",
            response: { subtype: "error", request_id: ev.request_id, error: "Not supported here." },
          });
      } else if (ev.type === "result") {
        result = ev;
        result.cut = interrupted;
        idle = true;
        if (interrupted) cutOff();
        // How full its context is now (it says so itself, without asking the model). Then the run ends; with a message
        // of the person's still waiting, the harness goes on with it by itself.
        void control({ subtype: "get_context_usage" }, 10_000).then((u) => {
          const c = contextOf(u);
          if (c && r.chat.code && !settled) {
            r.chat.code.context = c;
            lastUsed = c.used;
            r.send({ type: "context", context: c });
            r.save();
          }
          if (idle && !untaken.size && !bg.length) end();
        });
      }
    };

    child.stdout.on("data", (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const text = buf.slice(0, i);
        buf = buf.slice(i + 1);
        if (!settled) line(text);
      }
    });
    child.stderr.on("data", (chunk) => {
      stderr = (stderr + chunk).slice(-4000);
    });
    child.stdin.on("error", () => {});
    child.on("error", (e) => finish(new Error(`Claude Code couldn't be started: ${e.message}`)));
    child.on("close", (code) => {
      if (buf.trim() && !settled) line(buf);
      const said =
        stderr
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l && !l.startsWith("[claude-code:"))
          .pop() || "";
      // (The session to go on with isn't there: said on its way out, or as the turn's result, depending on the version.)
      if (
        resume &&
        !steps.size &&
        /No conversation found|No message found with message\.uuid/i.test(
          `${stderr} ${result?.is_error ? JSON.stringify(result.errors || result.result || "") : ""}`,
        )
      )
        return finish(new NoSession());
      // (Stopped for going round in circles: said so, whatever the harness said of its end.)
      if (circled) return finish(new Error(circled));
      if (!result) {
        return finish(
          new Error(
            plainError(
              `Claude Code stopped without finishing (${code})${said ? `: ${said}` : how === "plan" ? ": is it signed in? Run “claude” in a terminal once." : "."}`,
              r.found,
            ),
          ),
        );
      }
      // (A turn can be marked as failed though it ended with the model's answer, seen after a helper was refused in plan
      // mode: an error is one whose words aren't the answer that was already written.)
      const told = typeof result.result === "string" ? result.result.trim() : "",
        written = r.parts.findLast((p) => p.type === "text");
      const answered = !!told && written?.type === "text" && written.text.trim().endsWith(told);
      if (result.is_error && !answered && !result.cut)
        return finish(
          new Error(
            plainError(
              String(
                result.result ||
                  (Array.isArray(result.errors) && result.errors[0]) ||
                  (result.subtype === "error_max_turns"
                    ? "It stopped after too many steps. Say “go on” to continue."
                    : `Claude Code stopped (${result.subtype || "error"}).`),
              ),
              r.found,
            ),
          ),
        );
      // (Nothing was written as an answer but the result has one.)
      if (
        typeof result.result === "string" &&
        result.result.trim() &&
        !r.parts.some((p) => p.type === "text" && p.text.trim())
      )
        r.grow("text", result.result);
      finish();
    });

    // The message: the person's words (after what was said before, for a session that starts fresh), and their pictures.
    const mine = r.chat.history.at(-1),
      images = mine?.role === "user" ? mine.images || [] : [];
    // (A model on this computer, in a session that starts: the folder's files go before it, folderMap.)
    const fresh = !resume && !/^\/[\w:.-]+(\s|$)/.test(r.text);
    const begin = () =>
      say(
        [
          ...pictures(images),
          {
            type: "text",
            text:
              (fresh && local ? folderMap(r.folder) : "") +
              (fresh ? earlier(r.chat) : "") +
              r.text +
              (r.research ? RESEARCH : "") +
              (r.allow !== "plan" && asksSwarm(r.text) ? swarm(local, readSettings().ai.localHelpers) : ""),
          },
        ],
        null,
      );
    // (A model on this computer: the hooks that watch it are set up first, as the editor extensions set theirs up. A
    // harness that doesn't answer gets the message all the same, unwatched.)
    if (watch) {
      const all = [{ matcher: "*", hookCallbackIds: ["circles"] }];
      void control(
        { subtype: "initialize", hooks: { PreToolUse: all, PostToolUse: all, PostToolUseFailure: all } },
        15_000,
      ).then(() => {
        if (!settled) begin();
      });
    } else if (planHooks) {
      // (Another model in plan mode: only its commands are looked at.)
      void control(
        { subtype: "initialize", hooks: { PreToolUse: [{ matcher: "Bash|PowerShell", hookCallbackIds: ["plan"] }] } },
        15_000,
      ).then(() => {
        if (!settled) begin();
      });
    } else begin();
  });
}

/** One turn of a chat in code mode. The harness goes on in its own session where the chat's last turn ended; when
 *  that session is gone it starts fresh, told what was said before. */
export async function runCode(r: CodeRun): Promise<void> {
  let from = r.parts.length;
  /** For the chat's own record (its title, a later turn without code mode, a session that has to start fresh): the
   *  answer since the person's last message, and in a line what was done. */
  const record = (always: boolean) => {
    const mine = r.parts.slice(from);
    const did = mine.flatMap((p) =>
      p.type === "code" && p.kind !== "read" && p.kind !== "search" && (p.status === "done" || p.status === "error")
        ? [p.label]
        : [],
    );
    const text = mine
      .flatMap((p) => (p.type === "text" ? [p.text] : []))
      .join("\n\n")
      .trim();
    if (r.chat.history.at(-1)?.role === "user" && (always || text || did.length)) {
      r.chat.history.push({
        role: "assistant",
        content: `${text || (always ? "(still working)" : "(no answer)")}${did.length ? `\n\n(Done in ${r.folder}: ${did.slice(0, 30).join("; ")}${did.length > 30 ? "; …" : ""})` : ""}`,
      });
    }
  };
  /** The model got a message the person sent while it worked: it stands in the answer where that was. */
  const pickedUp = (q: Queued) => {
    record(true);
    const pictures = q.images?.length ? { images: q.images } : {};
    r.parts.push({ type: "queued", id: q.id, text: q.text, ...pictures });
    r.send({ type: "queued", id: q.id, text: q.text, ...pictures });
    r.chat.history.push({ role: "user", content: q.text, ...pictures });
    from = r.parts.length;
    r.inbox?.taken(q.id);
    r.save();
  };
  try {
    const bin = findClaude();
    if (!bin)
      throw new Error(
        "Claude Code wasn't found on this computer, and code mode works through it. Install it (claude.com/claude-code), or set CLAUDE_BIN to its path.",
      );
    if (!howOf(r.found.provider))
      throw new Error(
        `${r.found.provider.name} can't be used for code mode: it needs a model from your Claude plan, Strata, Ollama (on this computer or another), an Anthropic key or OpenRouter.${r.found.provider.place === "network" ? " A server that speaks only the OpenAI API can't drive it: code mode speaks Anthropic's API, which Ollama has and this server doesn't." : ""} Pick one of those, or switch Code off.`,
      );
    let dir = false;
    try {
      dir = fs.statSync(r.folder).isDirectory();
    } catch {
      /* not there */
    }
    if (!dir) throw new Error(`The folder ${r.folder} isn't there (any more). Pick another one for this chat.`);
    const session =
      r.chat.code && path.resolve(r.chat.code.folder) === path.resolve(r.folder) ? r.chat.code.session : undefined;
    // (Going on in a copy of the session, from an earlier answer: see CodeState.fork.)
    const fork = session ? r.chat.code?.fork : undefined;
    r.chat.code = {
      folder: r.folder,
      allow: r.allow,
      ...(session
        ? { session, ...(fork ? { fork } : {}), ...(r.chat.code?.context ? { context: r.chat.code.context } : {}) }
        : {}),
    };
    r.save();
    usedFolder(r.folder);
    await reach(r.found, r.signal);
    if (r.signal.aborted) throw new Error("Cancelled");
    try {
      await once(r, bin, session, pickedUp);
    } catch (e) {
      if (!(e instanceof NoSession)) throw e;
      delete r.chat.code.session;
      delete r.chat.code.fork;
      await once(r, bin, undefined, pickedUp);
    }
  } finally {
    record(false);
    afterTurn(r);
  }
}

// ---- Summarizing now, and the harness's own commands -----------------------------------------------------------------

/** Starts the harness to be asked something or told one thing, outside a turn: its lines as they come, and a way to
 *  write to it. */
function side(
  bin: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  signal: AbortSignal | undefined,
  onLine: (ev: any, write: (o: object) => void, end: () => void) => void,
  onClose: (stderr: string) => void,
) {
  const child = spawn(bin, args, { cwd, windowsHide: true, env, detached: process.platform !== "win32" });
  let buf = "",
    stderr = "",
    over = false;
  const write = (o: object) => {
    try {
      child.stdin.write(`${JSON.stringify(o)}\n`);
    } catch {
      /* it's gone */
    }
  };
  const end = () => {
    if (over) return;
    over = true;
    try {
      child.stdin.end();
    } catch {
      /* gone */
    }
    setTimeout(() => killTree(child), 5000).unref();
  };
  const stop = () => killTree(child);
  running.add(child);
  signal?.addEventListener("abort", stop);
  child.stdout.on("data", (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const text = buf.slice(0, i);
      buf = buf.slice(i + 1);
      try {
        onLine(JSON.parse(text), write, end);
      } catch {
        /* not JSON */
      }
    }
  });
  child.stderr.on("data", (chunk) => {
    stderr = (stderr + chunk).slice(-4000);
  });
  child.stdin.on("error", () => {});
  child.on("error", (e) => {
    stderr += e.message;
  });
  child.on("close", () => {
    running.delete(child);
    signal?.removeEventListener("abort", stop);
    onClose(stderr);
  });
  return { write, end };
}

/** Summarizes a code chat's session now (the harness's own /compact, which the model writes), rather than when its
 *  context is full. `keep`: what the summary should hold on to, in the person's words. Says how full it is after. */
export async function compactCode(
  chat: Chat,
  found: CodeRun["found"],
  signal: AbortSignal,
  keep = "",
): Promise<{ context: ContextUse | null; summary: string; before: number; session: string }> {
  const bin = findClaude(),
    code = chat.code,
    how = howOf(found.provider);
  if (!bin || !how)
    throw new Error("This model can't work in a folder, so there is nothing of Claude Code's to summarize.");
  if (!code?.session) throw new Error("This chat hasn't worked in its folder yet: there is nothing to summarize.");
  await reach(found, signal);
  const { env, args: modelArgs } = pointAt(found),
    first = how === "plan" || how === "anthropic",
    local = how === "strata" || how === "ollama";
  // (Started as a turn is, so that what it counts afterwards is what a turn reads.)
  const mcp = mcpFor(chat.id),
    scope = scopeOf(chat, code.folder),
    deny = denySettings(scope),
    temp: string[] = [];
  const file = (name: string, o: object) => {
    const f = path.join(os.tmpdir(), `archmarshal-${name}-${crypto.randomUUID()}.json`);
    fs.writeFileSync(f, JSON.stringify(o));
    temp.push(f);
    return f;
  };
  const args = [
    "-p",
    "--input-format",
    "stream-json",
    "--output-format",
    "stream-json",
    "--verbose",
    "--strict-mcp-config",
    "--permission-mode",
    "default",
    "--tools",
    toolsFor(code.allow, first, local),
    "--append-system-prompt",
    systemFor(chat, code.allow, !!mcp, local, scope),
    ...modelArgs,
    ...(mcp ? ["--mcp-config", file("mcp", { mcpServers: { archmarshal: { type: "http", url: mcp.url } } })] : []),
    ...scope.extras.flatMap((e) => ["--add-dir", e.path]),
    ...(deny ? ["--settings", file("settings", deny)] : []),
    "--resume",
    code.session,
  ];
  return new Promise((resolve, reject) => {
    let summary = "",
      before = 0,
      session = code.session!,
      result: any = null,
      context: ContextUse | null = null,
      asked = false;
    try {
      side(
        bin,
        args,
        code.folder,
        env,
        signal,
        (ev, write, end) => {
          if (ev.type === "system" && ev.subtype === "init" && typeof ev.session_id === "string")
            session = ev.session_id;
          else if (ev.type === "system" && ev.subtype === "compact_boundary")
            before = Number(ev.compact_metadata?.pre_tokens ?? ev.compact_metadata?.preTokens) || 0;
          else if (ev.type === "user" && !summary) {
            // (What it keeps of the conversation: it hands that to the model as a message of the person's.)
            const text = typeof ev.message?.content === "string" ? ev.message.content : resultText(ev.message?.content);
            if (/^This session is being continued/i.test(text.trim())) summary = text.trim();
          } else if (ev.type === "control_response" && asked) {
            context = contextOf(ev.response?.subtype === "success" ? ev.response.response : null);
            end();
          } else if (ev.type === "control_request")
            write({
              type: "control_response",
              response: { subtype: "error", request_id: ev.request_id, error: "Not supported here." },
            });
          else if (ev.type === "result") {
            result = ev;
            asked = true;
            write({
              type: "control_request",
              request_id: crypto.randomUUID(),
              request: { subtype: "get_context_usage" },
            });
            setTimeout(end, 10_000).unref();
          }
        },
        (stderr) => {
          mcp?.done();
          for (const f of temp) fs.rm(f, () => {});
          if (signal.aborted) return reject(new Error("Stopped"));
          const said =
            stderr
              .split(/\r?\n/)
              .map((l) => l.trim())
              .filter((l) => l && !l.startsWith("[claude-code:"))
              .pop() || "";
          if (!result)
            return reject(
              new Error(plainError(`Claude Code stopped without summarizing${said ? `: ${said}` : "."}`, found)),
            );
          if (result.is_error)
            return reject(
              new Error(
                plainError(
                  String(
                    result.result ||
                      (Array.isArray(result.errors) && result.errors[0]) ||
                      "Claude Code couldn't summarize it.",
                  ),
                  found,
                ),
              ),
            );
          resolve({ context, summary, before, session });
        },
      ).write({
        type: "user",
        message: { role: "user", content: [{ type: "text", text: `/compact${keep.trim() ? ` ${keep.trim()}` : ""}` }] },
        uuid: crypto.randomUUID(),
      });
    } catch (e) {
      mcp?.done();
      for (const f of temp) fs.rm(f, () => {});
      reject(new Error(`Claude Code couldn't be started: ${(e as Error).message}`));
    }
  });
}

/** A command of the harness's own that a chat can be sent ("/init", "/code-review", a skill or command of the
 *  person's or the folder's). */
export interface HarnessCommand {
  name: string;
  about: string;
  hint?: string;
  own?: true;
}
/** Of the harness's built-in commands, the ones that are a task for the model in the folder (the others are for its
 *  own terminal: its settings, its windows, its account). */
const TASKS = new Set(["init", "code-review", "security-review", "simplify", "verify", "debug", "run"]);
const commandsKept = new Map<string, { at: number; list: Promise<HarnessCommand[]> }>();

/** The commands a chat in this folder can send to the harness with this model: asked of the harness itself (it lists
 *  them without calling a model), every five minutes at most. */
export function harnessCommands(folder: string, found: CodeRun["found"]): Promise<HarnessCommand[]> {
  const bin = findClaude(),
    how = howOf(found.provider);
  if (!bin || !how) return Promise.resolve([]);
  // (A model that isn't the plan's has the harness's own config folder: the same commands whichever it is.)
  const key = `${how === "plan" ? "plan" : "own"}\n${path.resolve(folder).toLowerCase()}`,
    had = commandsKept.get(key);
  if (had && Date.now() - had.at < 5 * 60_000) return had.list;
  const list = new Promise<HarnessCommand[]>((resolve) => {
    let said: HarnessCommand[] | null = null;
    const timer = setTimeout(() => resolve(said || []), 20_000);
    try {
      const h = side(
        bin,
        [
          "-p",
          "--input-format",
          "stream-json",
          "--output-format",
          "stream-json",
          "--verbose",
          "--no-session-persistence",
          "--strict-mcp-config",
          "--tools",
          "",
        ],
        folder,
        pointAt(found).env,
        undefined,
        (ev, _write, end) => {
          if (ev.type !== "control_response") return;
          const all: any[] = Array.isArray(ev.response?.response?.commands) ? ev.response.response.commands : [];
          said = all
            .filter(
              (c) => typeof c?.name === "string" && /^[\w:.-]{1,60}$/.test(c.name) && (!c.builtin || TASKS.has(c.name)),
            )
            .map((c): HarnessCommand => ({
              name: c.name,
              about: short(String(c.menuDescription || c.description || ""), 150),
              ...(typeof c.argumentHint === "string" && c.argumentHint ? { hint: short(c.argumentHint, 60) } : {}),
              ...(c.builtin ? {} : { own: true as const }),
            }));
          end();
        },
        () => {
          clearTimeout(timer);
          if (!said) commandsKept.delete(key);
          resolve(said || []);
        },
      );
      h.write({ type: "control_request", request_id: "initialize", request: { subtype: "initialize" } });
    } catch {
      clearTimeout(timer);
      commandsKept.delete(key);
      resolve([]);
    }
  });
  commandsKept.set(key, { at: Date.now(), list });
  return list;
}
