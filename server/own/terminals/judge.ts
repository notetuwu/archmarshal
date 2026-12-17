// Code mode's reading of a command: whether Auto runs it unasked (in a new shell, or an open terminal), and the
// command a model sent, checked.
import os from "node:os";
import { endsOthers, judgeCommand } from "../../code/policy";
import { hidden, scopeOf } from "../../code/scope";
import { readChat } from "../../store";
import { Refused } from "../where";
import { type Shell, ownFolder } from "./pick";

/** Whether Auto runs the command in a new shell unasked. The folder is the model's choice (or the home folder), so it
 *  gives no leave to change anything there: only the chat's own folder does, and the one for temporary files. cmd's
 *  own way of writing commands isn't read with certainty, so those are asked. */
export function autoRuns(command: string, shell: Shell, folder: string, chatId: string): boolean {
  if (shell === "cmd") return false;
  // (A web page in the person's own browser: the one window that may open by itself. Nothing but a plain address.)
  if (
    shell === "ps" &&
    /^(start-process|start|saps)\s+(-filepath\s+)?("|'|)https?:\/\/[\w.~:/?=%+-]+\3$/i.test(command)
  )
    return true;
  if (
    shell === "ps" &&
    /^(start-process|start|saps)\s+(-filepath\s+)?'https?:\/\/[\w.~:/?#@!*+,=%&-]+'$/i.test(command)
  )
    return true;
  const own = ownFolder(chatId),
    chat = own ? readChat(chatId) : null,
    scope = chat && scopeOf(chat, own);
  return (
    "allow" in
    judgeCommand(
      command,
      shell === "ps" ? "ps" : "bash",
      {
        cwd: own || os.tmpdir(),
        roots: own ? [own] : [],
        writable: own ? [own] : [],
        attended: true,
        temp: os.tmpdir(),
        ...(scope ? { hidden: (f: string) => hidden(scope, f) } : {}),
      },
      folder,
    )
  );
}

/** Whether code mode's reading finds that a command in an open terminal only reads (Auto runs it unasked there).
 *  `folder`: where the terminal started ("" for SSH: nothing on the other computer counts as this one's to read). cmd's
 *  own way of writing commands isn't read with certainty, so those are asked. */
export function readsOnly(command: string, shell: Shell, folder: string): boolean {
  if (shell === "cmd") return false;
  const roots = folder ? [folder] : [];
  return (
    "allow" in
    judgeCommand(
      command,
      shell === "ps" ? "ps" : "bash",
      {
        cwd: folder || os.tmpdir(),
        roots,
        writable: [],
        attended: true,
        readOnly: true,
        trusted: [],
        temp: os.tmpdir(),
      },
      folder || os.tmpdir(),
    )
  );
}

/** The command a model sent, checked: one line, no control characters, not too long; and code mode's reading of it.
 *  Throws Refused for what is never run; answers why code mode's Auto would ask about it ("" when it wouldn't). */
export function judged(commandRaw: unknown, shell: Shell, folder: string): { command: string; why: string } {
  const command = typeof commandRaw === "string" ? commandRaw.trim() : "";
  if (!command) throw new Refused("Say the command to run (command).");
  if (/[\r\n]/.test(command))
    throw new Refused(
      "One line at a time: send each command as a call of its own (or join them with ; in PowerShell and bash, & in cmd).",
    );
  if (/[\u0000-\u0008\u000b-\u001f\u007f]/.test(command))
    throw new Refused("The command has control characters in it (keys like Ctrl+C aren't sent this way).");
  if (command.length > 2000) throw new Refused("That command is too long (2000 characters at most).");
  // (Never another program's end, by its name: refused here as in every mode of code mode, Bypass too.)
  const ends = endsOthers(command, shell === "ps" ? "ps" : shell === "cmd" ? "cmd" : "bash");
  if (ends)
    throw new Refused(
      `Not run, and not asked: ${ends.replace(/\.$/, "")}, which also ends programs that aren't yours (the user's own browser or editor, this app). End only what you started, by its process id (taskkill /PID <id> /T /F, kill <id>, Stop-Process -Id <id>). If you don't know the id, leave it running and say so.`,
    );
  const v = judgeCommand(command, shell === "ps" ? "ps" : "bash", {
    cwd: folder,
    roots: [folder],
    writable: [folder],
    attended: true,
    temp: os.tmpdir(),
  });
  return { command, why: "ask" in v ? v.ask : "" };
}
