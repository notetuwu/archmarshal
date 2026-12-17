// Running a command in a terminal (terminal_run) and reading what one printed (terminal_read).
import os from "node:os";
import { termOpen, termOutput, termSessions } from "../../term";
import type { OwnTool, Proposal } from "../tools";
import { Refused } from "../where";
import { text, str, MOST_WAIT, MOST_OUT, plain } from "./helpers";
import { session, keptOf, shellOf, folderOr, shellPick, type Shell, folderPick, whereOf } from "./pick";
import { judged, readsOnly, autoRuns } from "./judge";
import { busy, question, answer, runIn, freeOwn, inFolder, noteOwn, running } from "./run";

export const run: OwnTool = {
  name: "terminal_run",
  label: ["Run a command in a terminal", "Running a command in a terminal", "Ran a command in a terminal"],
  kinds: ["chat", "code", "talk"],
  risk: "changes the computer",
  about: (a) => text(a.command, 120),
  description:
    "Runs one command in a terminal of the drawer and answers what it printed: in an open one (terminal: its id or its name, from terminals_list; an SSH one runs it on that computer), or, with none named, in a folder (folder, and shell): in this chat's own terminal, the one its earlier commands ran in, when it's free (a new one opens only while that one is busy). Use an open terminal of the user's (an SSH one above all) only when the user told you to work in it; then keep working in that one. Archmarshal asks the user itself when it must, following the chat's mode, with the exact command and where it runs: just call it, don't ask first. It waits up to `wait` seconds; a command that hasn't ended by then is left running in the terminal, and the answer says so (terminal_read shows more later). Commands that end programs by their name are never run. One line per call. Keys like Ctrl+C and passwords are the user's to type.",
  parameters: {
    type: "object",
    properties: {
      command: str(
        "The command, one line, as it would be typed (PowerShell, cmd or bash, as the terminal's shell is).",
      ),
      terminal: str(
        "An open terminal's id or name (terminals_list), only one the user told you to work in. Left out: this chat's own terminal, or a new shell (not in code mode, which has its own shell).",
      ),
      folder: str(
        "For a new shell: the folder it runs in, as a full path. Left out: this chat's folder, or the home folder; don't ask the user for one.",
      ),
      shell: str(
        "For a new shell: which one (powershell, pwsh, gitbash, cmd). Left out: the first found, PowerShell on Windows.",
      ),
      wait: {
        type: "number",
        description: `How many seconds to wait for it to end (1 to ${MOST_WAIT}; left out: 30).`,
      },
    },
    required: ["command"],
  },
  run: async (a, ctx): Promise<Proposal> => {
    const seconds = Math.max(1, Math.min(MOST_WAIT, Math.round(Number(a.wait) || 30)));
    if (text(a.terminal)) {
      const s = session(a.terminal),
        k = keptOf(s);
      const { command, why } = judged(a.command, shellOf(s), s.kind === "ssh" ? os.tmpdir() : s.folder);
      const not = busy(s);
      if (not) throw new Refused(`Not now: ${not}`);
      const head =
        s.kind === "ssh"
          ? k
            ? `Run this command on the computer ${k.host} (as ${k.user}, over SSH), in the terminal "${s.title}"?`
            : `Run this command on another computer, over SSH, in the terminal "${s.title}"?`
          : `Run this command in the terminal "${s.title}" (it started in ${s.folder})?`;
      return {
        // The chat's mode, SSH too: Bypass runs it unasked; Auto only what code mode's reading finds only reads (where an
        // open terminal is by now isn't known, and paths on another computer can't be judged here, so nothing that
        // changes anything passes); Ask first asks.
        free: readsOnly(command, shellOf(s), s.kind === "ssh" ? "" : s.folder) ? "edits" : "all",
        // (An SSH session's own judging of paths means nothing on the other computer: only what's refused counts there.)
        ask: question(head, command, s.kind === "ssh" ? "" : why),
        go: async () => {
          const now = termSessions().find((x) => x.id === s.id);
          if (!now?.alive) throw new Refused("That terminal ended since the user was asked: nothing was run.");
          const still = busy(now);
          if (still) throw new Refused(`Nothing was run: ${still}`);
          return answer(now, command, await runIn(now, command, seconds, ctx.signal, ctx.chatId), seconds);
        },
      };
    }
    // (A code chat has its own shell: here only a terminal the user named.)
    if (ctx.kind === "code")
      throw new Refused(
        "Say which terminal (terminal: its id or name, from terminals_list), one the user told you to work in. For anything else use your own shell tool.",
      );
    const folder = folderOr(a.folder, ctx.chatId),
      sh = shellPick(a.shell);
    const kind: Shell = sh.id === "powershell" || sh.id === "pwsh" ? "ps" : sh.id === "cmd" ? "cmd" : "posix";
    const { command, why } = judged(a.command, kind, folder);
    return {
      free: autoRuns(command, kind, folder, ctx.chatId) ? "edits" : "all",
      ask: question(
        `${freeOwn(ctx.chatId, sh.id) ? `Run this command in ${folder}, in the ${sh.label} terminal this chat uses` : `Open a new ${sh.label} terminal in ${folder} and run this command in it`}?`,
        command,
        why,
      ),
      go: async () => {
        // (This chat's own terminal when one is free, moved to the folder first; else a new one, which becomes its own.)
        const mine = freeOwn(ctx.chatId, sh.id);
        if (mine)
          return answer(
            mine,
            command,
            await runIn(mine, inFolder(command, kind, folder), seconds, ctx.signal, ctx.chatId),
            seconds,
          );
        const s = termOpen({ shell: sh.id, folder: folderPick(folder) });
        noteOwn(ctx.chatId, s);
        return answer(s, command, await runIn(s, command, seconds, ctx.signal, ctx.chatId), seconds);
      },
    };
  },
};

export const read: OwnTool = {
  name: "terminal_read",
  label: ["Read a terminal", "Reading a terminal", "Read a terminal"],
  kinds: ["chat", "code", "talk"],
  risk: "reads",
  about: (a) => text(a.terminal),
  description:
    "What an open terminal shows lately, as plain text (the end of it): to see how a command that was left running is getting on.",
  parameters: {
    type: "object",
    properties: {
      terminal: str("The terminal's id (terminals_list)."),
      chars: {
        type: "number",
        description: "How much of its end to read, in characters (200 to 12000; left out: 3000).",
      },
    },
    required: ["terminal"],
  },
  run: async (a) => {
    const q = text(a.terminal, 120),
      s = termSessions().find((x) => x.id === q) || session(q);
    const n = Math.max(200, Math.min(MOST_OUT, Math.round(Number(a.chars) || 3000)));
    const all = plain(termOutput(s.id) || "").trimEnd(),
      end = all.slice(-n);
    const r = running.get(s.id);
    return {
      text: `The terminal "${s.title}" (id ${s.id}, ${whereOf(s)})${s.alive ? (r ? `: a command of a chat still runs in it (${r.command.slice(0, 80)})` : "") : ": it ended"}. ${end ? `Its last ${end.length < all.length ? `${end.length} of ${all.length} characters` : "lines"}:\n${end}` : "It shows nothing yet."}`,
    };
  },
};
