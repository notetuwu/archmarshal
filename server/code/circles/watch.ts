// The watcher of one turn (the overview is in index.ts): the rows of calls it keeps count of, and what the
// model is told, or refused, when one gets too long.
import { endsOthers } from "../policy";
import { commandOf, DETOUR_WORDS, type Detour, detourOf, headOf, isEdit, isShell, keyOf, kindOf } from "./calls";

/** What the model is told, and what the step shows the person beside it. `deny`: the call isn't run. */
export interface Nudge {
  say: string;
  note: string;
  deny?: true;
  /** Its turn is to be stopped now. */ stop?: true;
}
/** How long a row may get before it's pointed out. */
const SEARCH_ROW = 6,
  FAILED_ROW = 2;
/** The same tool or command failing this often in a turn, with other calls between (no file changed since). */
const FAILED_TURN = 3;
/** Calls after its last change, with nothing more changed, before it's asked whether it's done. */
const AFTER_CHANGE = 6;
/** Nudges before it's told to answer without more tools; calls refused after that before the turn is stopped. */
const NUDGES = 3,
  REFUSED = 2;

/** One watcher for a turn of a chat, keeping track of the main conversation and of each helper apart. `asked`: the
 *  person's message, to tell whether they asked for what would otherwise be a detour. `attended`: the person is at
 *  the chat (not Keep going, where starting the app and looking at it is the work): detours and the calls after a
 *  change are watched. */
export function circles(asked = "", attended = true) {
  interface State {
    seen: Set<string>;
    searches: number;
    failed: number;
    failedTool: string;
    fails: Map<string, number>;
    changed: boolean;
    since: number;
  }
  const by = new Map<string, State>();
  const of = (who: string) => {
    let s = by.get(who);
    if (!s)
      by.set(
        who,
        (s = { seen: new Set(), searches: 0, failed: 0, failedTool: "", fails: new Map(), changed: false, since: 0 }),
      );
    return s;
  };
  let nudges = 0,
    refused = 0;
  /** The detours already held back once (a second try runs: the person may have asked in other words). */
  const held = new Set<Detour>();

  /** A nudge given: counted, and past the last one it's told to stop using tools. */
  const nudge = (n: Nudge): Nudge => {
    nudges++;
    return n;
  };
  const final = (): Nudge => {
    refused++;
    if (refused > REFUSED)
      return { deny: true, stop: true, say: "Stopped.", note: "Stopped for going round in circles" };
    return {
      deny: true,
      say: `Not run. You have been told ${nudges} times that you are going round in circles, so no more tools this turn. Answer the user now with what you found, and say plainly what you couldn't find or finish.`,
      note: "It kept going round in circles: told to answer with what it has",
    };
  };
  const lastWord = (say: string, note: string): Nudge => {
    nudges++;
    return { say, note };
  };

  return {
    /** Before a call runs (the PreToolUse hook): refused when it ends programs by name, when it's a detour the person
     *  didn't ask for (the first time), or when it was made before and nothing changed since. */
    before(tool: string, input: any, who = ""): Nudge | null {
      // (Whatever else: never another program's end.)
      const ends = isShell(tool)
        ? endsOthers(String(input?.command || ""), tool === "PowerShell" ? "ps" : "bash")
        : null;
      if (ends) {
        of(who).since++;
        return {
          deny: true,
          say: "Not run: this ends programs by their name, which also ends ones that aren't yours (the user's own browser or editor, this app). End only what you started, by its process id (taskkill //PID <id> //T //F, kill <id>, Stop-Process -Id <id>). If you don't know the id, leave it running and say so in your answer.",
          note: "Not run: it would end programs by name, the person's own too",
        };
      }
      if (nudges >= NUDGES + 1) return final();
      const s = of(who),
        kind = kindOf(tool, input);
      const detour = detourOf(tool, input);
      if (attended && detour && !held.has(detour) && !DETOUR_WORDS[detour].asked.test(asked)) {
        held.add(detour);
        s.since++;
        if (nudges >= NUDGES) {
          nudges++;
          return final();
        }
        return nudge({
          deny: true,
          say: `Not run: the user didn't ask you to ${DETOUR_WORDS[detour].what}, and this rule of the app comes before anything the project's own files (CLAUDE.md and the like) say about checking work. If your change is made, stop here and answer: say what you changed and what you didn't check. Only if the task can't be finished without it, say why in one sentence and make the call again.`,
          note: `Not asked for: it was told to finish without it (to ${DETOUR_WORDS[detour].what})`,
        });
      }
      if ((kind === "search" || kind === "read") && s.seen.has(keyOf(tool, input))) {
        s.since++;
        if (nudges >= NUDGES) {
          nudges++;
          return final();
        }
        return nudge({
          deny: true,
          say: "Not run: you made this exact call before and nothing has changed since, so its result further up still holds. Use it. If you have what you need now, answer; if not, say what is still missing.",
          note: "It had made this very call already: told to use that result",
        });
      }
      return null;
    },
    /** After a call ran (PostToolUse, PostToolUseFailure): what it adds to the rows it's in. */
    after(tool: string, input: any, failed: boolean, who = ""): Nudge | null {
      const s = of(who),
        kind = kindOf(tool, input);
      // A change (a file edited or written): the rows after it start again.
      if (isEdit(tool) && !failed) {
        s.changed = true;
        s.since = 0;
        s.fails.clear();
      } else if (attended && s.changed && ++s.since >= AFTER_CHANGE) {
        s.since = 0;
        if (nudges >= NUDGES)
          return lastWord(
            "Stop using tools now: answer the user with what you changed, and say what you didn't check.",
            "Still going after its change: it was told to answer now",
          );
        return nudge({
          say: `You made your change ${AFTER_CHANGE} calls ago and have changed nothing since. If it's done, stop here and answer: say what you changed and what you didn't check. If something the user asked for is still missing, make that change now.`,
          note: `${AFTER_CHANGE} calls since its last change: it was asked whether it's done`,
        });
      }
      if (failed) {
        // (A command that ends with an error is often just its answer, a failing test say: only the same command
        // failing again counts. Another tool, an edit say, counts whatever it was given.)
        const shell = isShell(tool),
          what = shell ? `${tool}\n${commandOf(input)}` : tool;
        s.failed = s.failedTool === what ? s.failed + 1 : 1;
        s.failedTool = what;
        // (And the same tool or program failing again with other calls between: browser_open, a look, browser_open.)
        const head = headOf(tool, input),
          n = (s.fails.get(head) || 0) + 1;
        s.fails.set(head, n);
        const name = shell ? `"${head.split("\n")[1]}"` : `The ${tool.replace(/^mcp__archmarshal__/, "")} tool`;
        if (s.failed >= FAILED_ROW || n >= FAILED_TURN) {
          const again = s.failed >= FAILED_ROW;
          s.failed = 0;
          if (!again) s.fails.set(head, 0);
          if (nudges >= NUDGES)
            return lastWord(
              "That failed again. Stop using tools now: answer the user with what you have, and say what is in the way.",
              "Failed again: it was told to stop and say what's in the way",
            );
          if (again)
            return nudge({
              say: `${shell ? "That command" : `The ${tool} tool`} failed ${FAILED_ROW} times in a row. Don't try another variation blindly: look at what the error says and at the file or folder as it is now, or tell the user what is in the way.`,
              note: "Failed twice in a row: it was told to look before trying again",
            });
          return nudge({
            say: `${shell ? `Commands with ${name}` : name} failed ${n} times this turn. It won't work here as you are using it: stop trying it. Finish with what you have and tell the user what was in the way.`,
            note: `${shell ? "That command" : "That tool"} failed ${n} times: it was told to stop trying it`,
          });
        }
        return null;
      }
      s.failed = 0;
      if (kind === "change" || kind === "other") {
        s.seen.clear();
        s.searches = 0;
        return null;
      }
      s.seen.add(keyOf(tool, input));
      if (kind === "read") {
        s.searches = 0;
        return null;
      }
      if (++s.searches < SEARCH_ROW) return null;
      s.searches = 0;
      if (nudges >= NUDGES) {
        nudges++;
        return {
          say: "Stop searching and stop using tools now: answer the user with what you found, and say plainly what you couldn't find.",
          note: "Still searching: it was told to answer with what it has",
        };
      }
      return nudge({
        say: `That makes ${SEARCH_ROW} searches in a row without reading or changing a file. Stop searching: if the results point to a file, read it; if they found nothing, what you're looking for is most likely not in this folder, so say so and answer.`,
        note: `${SEARCH_ROW} searches in a row: it was told to read what it found or answer`,
      });
    },
  };
}
