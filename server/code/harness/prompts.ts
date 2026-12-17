// What the harness is told besides its own instructions: which tools it has, how to work (shorter for a model on
// this computer), and what's added to a message (deep research, a swarm of helpers).
import type { CodeAllow } from "../../../shared/code";
import type { Chat } from "../../../shared/types";
import { readProject } from "../../projects";
import { readSettings } from "../../store";
import { type Scope, scopeWords } from "../scope";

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
 *  2026-12-12, code/circles: without "do only what was asked" it went off fixing a failing test and rebuilding a
 *  bundle it had not been asked about; it searched with ls and find in the shell where Glob and Grep would do.) */
const LOCAL = `

How to work here, in few steps:
- Before your first tool call, say in one sentence what you need to find out and where it most likely is.
- Find files with Glob and Grep and read them with Read, not with ls, find, grep, cat or sed in the shell. Make the calls that don't depend on each other in one message.
- Do only what was asked. Leave other problems you notice (a failing test, an old build) as they are and mention them at the end.
- Before you change anything, say in one sentence what is wrong and what you will change. If two tries at the same thing fail, stop and say what you found.
- As soon as you can answer, stop calling tools and answer.`;
/** For a local model whose answers are short (models.ts, answerRoom): a file longer than that has to come in parts. */
const inParts = (room: number) =>
  `\n- One message of yours has room for about ${Math.round(room / 1000)},000 tokens, your thinking included, and a file that doesn't fit isn't written at all. Write a file of more than about ${Math.round(room / 40 / 50) * 50} lines in parts: the first part with Write, then each next part with Edit.`;
/** For a model on this computer, outside Keep going and plan mode: who checks its work. Measured on 2026-12-12 on a
 *  copy of Archmarshal itself (code/circles): after a right edit it went on to prove it worked, as the project's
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
const SYSTEM =
  "You are working inside the user's personal assistant app, in the folder shown beside the chat. They see every step you take (each file you read, each command) and every file change live, and can open any file there, so be brief: don't paste whole files or long outputs back into your answer, say in a few plain sentences what you did and what's left.";
/** (Not in Keep going: nobody is there to answer.) */
/** Plan mode: what its commands may do (code/policy, judgeLook, through the harness's hooks). */
const PLAN_LOOKS =
  " While planning, commands that only read run (ls/dir, cat/Get-Content, rg/grep/Select-String, Get-ChildItem, git status/log/diff/show), in this project's folders and outside them: use them to look at the code and at what the request names. What changes things, installs, builds, tests or reaches the network is refused until the plan is approved: put it in the plan as a step.";
const ASKS =
  " When what they want can be understood in ways that lead to different work, ask them with the AskUserQuestion tool before starting rather than guessing.";
/** Every code chat has a browser of its own (code/browser.ts, given to it by code/mcp.ts). */
const LOOKS =
  " You have a browser of your own for pages on this computer (the archmarshal tools browser_open, browser_screenshot, browser_click, browser_type, browser_text, browser_console, browser_inspect): to see a page you built or changed, open it there and look, rather than assuming it works.";
/** Keep going (shared/loop.ts): how to work in a loop. General and the same every round; what this round is about is
 *  in the round's own message (server/loop/). */
const LOOP = `

You are in "Keep going": you work unattended, round after round, until a checklist of what "done" means is met. The person is not watching and can't answer. Never ask them anything and never wait for them: decide yourself, and write down what you assumed with loop_note (a question only they can answer goes there too, as kind "question"). Look at what you build: start the app on this computer and use the browser tools rather than assuming a page works. When you have checked that an item of the checklist is met, say so with loop_item (its id, and what shows it: a test's name, a picture's name, what the console says). When you believe all are met, call loop_done and end your turn. Your own word never closes an item: after each round your work is committed, checks run and a judge looks.
Work only inside your own folder, and keep logs and temporary files there too (not in /tmp or the home folder). The usual work there is never held up. Commands that reach other computers (git push, ssh, deploying), change this computer (installing programs or global packages) or touch files outside your folder wait until the person allows them, which can take hours: do without them where you can, and note it with loop_note. Start servers in the background; to see one is up, wait a few seconds and open its page with browser_open (it waits for the page to load, and says so if nothing answers) rather than polling log files in a loop. Stop them by their process id, never by name (taskkill /IM node.exe or pkill node would end this app too). Don't open windows on the person's screen (no "start", no "explorer", no editor): use your own browser tools.`;
/** A chat in quiet mode (Chat.quiet). */
const QUIET =
  "\n\nQuiet mode: say only what's necessary. No narration between steps and no announcing what you're about to do: work in silence, and end the turn with one short summary (what was done, what's left, anything critical).";
/** Added to a message that asks for its work to be split among helpers. */
export const swarm = (local: boolean, n: number) => `

(From the app: the user asked for this message's work to be split among helpers ("swarm it"). Do it this way. 1. Before anything else, write the request as a to-do list (TodoWrite): one item for each piece that stands by itself, with every detail the user gave for it, in their words. 2. Hand the pieces to helpers with the Task tool${local ? (n > 1 ? `, at most ${n} at once (start them in one message so they run side by side)` : ", one after another (this computer works on one thing at a time)") : ", several in one message where they don't depend on each other"}. A helper knows nothing of this conversation: give each the files it concerns, the exact names, classes and values to use, what to check before it reports (start the app and look at it, for anything that shows), and to report what it changed and what it couldn't do. 3. Don't do those pieces yourself while helpers have them. 4. When they report, check each against the list, finish or fix what's missing, and answer with what was done and what wasn't.)`;

/** Added to a message sent with deep research on. */
export const RESEARCH = `

(From the app: the user switched on deep research for this message. Work like this. 1. Look at the files in the folder that bear on the question, only as far as needed to know what matters here: what the project is, the versions and tools it uses, how it does this now. 2. Call deep_research once, with the question and, as context, those facts in a few sentences. It searches the web and takes minutes. 3. Answer from its notes and from the project: what was found, and what it means for this project, naming the files it concerns. Put the number of the source in square brackets after each statement from the web, like [2]. No list of sources at the end: the app shows it. Change no files unless the message asks for it.)`;
/** What a project's chat is told besides: that it's one of several, how to work with the others, and what the person
 *  wrote for all of them. */
function inProject(chat: Chat): string {
  const project = chat.project ? readProject(chat.project) : null;
  if (!project) return "";
  return `\n\nThis chat is one of several in the user's project "${project.name}"; the others may be working at the same time, each with its own model${chat.place?.kind === "worktree" ? ". You work in a copy of the project of your own (a git worktree on its own branch), so change files only here; the user merges your work later" : ", in the same folder: don't undo changes you didn't make"}. With the archmarshal tools you can see the other chats (chats_list), message one (chat_send) and start a new one as a worker on a self-contained task (chat_start); use them when the user asks for it or when work clearly splits, not for things you can simply do. A message that begins "Message from … (chat …)" comes from another chat, not from the user.${project.instructions?.trim() ? `\n\nThe user's standing instructions for this project:\n${project.instructions.trim().slice(0, 8000)}` : ""}`;
}
/** The harness's tools for a turn, and what it's told besides its own instructions. (Searching the web is done by
 *  Anthropic's servers: only they have it. And in plan mode the harness only starts helpers after a safety check that
 *  its own service does: without it every helper is refused, so there are none.) */
export const toolsFor = (allow: CodeAllow, first: boolean, local: boolean) =>
  [...TOOLS, ...(first ? ["WebSearch"] : [])]
    .filter((t) => first || allow !== "plan" || t !== "Task")
    .filter((t) => !local || !NOT_LOCAL.includes(t))
    .filter((t) => allow !== "loop" || (t !== "AskUserQuestion" && t !== "ExitPlanMode"))
    .join(",");
/** Whether the work is checked as a person at the chat wants it (not in Keep going, which checks its own). */
export const attendedLocal = (chat: Chat, allow: CodeAllow, local: boolean) => local && allow !== "loop" && !chat.loop;
/** `room`: how many tokens one answer may have, for a local model. */
export const systemFor = (chat: Chat, allow: CodeAllow, mcp: boolean, local: boolean, scope: Scope, room?: number) =>
  SYSTEM +
  (allow === "loop" ? "" : ASKS) +
  (allow === "plan" ? PLAN_LOOKS : "") +
  (mcp ? (attendedLocal(chat, allow, local) ? LOOKS_LOCAL : LOOKS) : "") +
  (local
    ? LOCAL +
      (room && room < 16_000 ? inParts(room) : "") +
      (attendedLocal(chat, allow, local) && allow !== "plan" ? checkWords(chat) : "") +
      (allow === "plan" ? "" : `\n\n${helpersLocal(readSettings().ai.localHelpers).trim()}`)
    : "") +
  inProject(chat) +
  scopeWords(scope, chat.place?.kind === "worktree") +
  (allow === "loop" || chat.loop ? LOOP : "") +
  (chat.quiet ? QUIET : "");
