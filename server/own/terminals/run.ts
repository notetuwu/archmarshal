// Running a command in a terminal: one at a time, in the folder it was judged for, waiting for it to end, and the
// answer the model reads.
import crypto from "node:crypto";
import type { TermInfo } from "../../../shared/term";
import { chatInfo } from "../../store";
import { termOutput, termSessions, termTap, termType, termUse } from "../../term";
import type { OwnResult } from "../tools";
import { Refused } from "../where";
import { type Shell, shellOf } from "./pick";
import { plain, MOST_OUT } from "./helpers";

// ---- Running a command in one ------------------------------------------------------------------------------------------

/** The commands a chat runs right now, by session: one at a time in a terminal. */
export const running = new Map<string, { command: string; since: number }>();

/** The terminals a chat opened for its commands, by chat: the next command without a terminal named goes into one of
 *  them that's free (same shell, still open, nothing running), so a chat keeps one tab rather than one per command. A
 *  second opens only while the first is busy (a long copy left running). */
const ownTerms = new Map<string, string[]>();
export function freeOwn(chatId: string, shellId: string): TermInfo | undefined {
  const open = termSessions(),
    ids = (ownTerms.get(chatId) || []).filter((id) => open.some((s) => s.id === id && s.alive));
  ownTerms.set(chatId, ids);
  return ids
    .map((id) => open.find((s) => s.id === id)!)
    .find((s) => s.kind === "local" && s.shell === shellId && !busy(s));
}
export function noteOwn(chatId: string, s: TermInfo) {
  ownTerms.set(chatId, [...(ownTerms.get(chatId) || []), s.id]);
}
/** The command, first going to `folder` (a terminal used before may have moved on): it runs where it was judged. */
export function inFolder(command: string, shell: Shell, folder: string): string {
  if (shell === "ps") return `Set-Location -LiteralPath '${folder.replace(/'/g, "''")}'; ${command}`;
  if (shell === "cmd") return `cd /d "${folder}" && ${command}`;
  return `cd '${folder.replace(/'/g, `'\\''`)}' && ${command}`;
}

/** The command as typed, with a line after it that says it ended (and how): a mark the model never sees, written so
 *  that its echo on the screen isn't the mark itself. */
function typed(command: string, shell: Shell, tag: string): string {
  if (shell === "ps") return `${command}; Write-Output ('__AM_END_' + '${tag}:' + $?)\r`;
  if (shell === "cmd") return `${command} & echo __AM_END_^${tag}:\r`;
  return `${command}; echo "__AM_END_""${tag}:$?"\n`;
}

/** Why the terminal can't be typed into now ("" when it can): a command of a chat still runs in it, or it waits for
 *  a password or an answer (an SSH session at its question: the person answers that, not a command). */
export function busy(s: TermInfo): string {
  const r = running.get(s.id);
  if (r)
    return `A command of a chat still runs in it (${r.command.slice(0, 80)}, for ${Math.round((Date.now() - r.since) / 1000)} s): wait for it (terminal_read), or ask the user to stop it there (Ctrl+C).`;
  const last =
    plain(termOutput(s.id) || "")
      .trimEnd()
      .split("\n")
      .at(-1) || "";
  if (/(password|passphrase|pin)[^\n]*:\s*$/i.test(last))
    return "It waits for a password: the user types that in the terminal (the drawer at the bottom), never a chat.";
  if (/\((yes\/no|y\/n)[^)]*\)\??\s*:?\s*$/i.test(last))
    return "It waits for the user's answer to a question in it: they answer that in the terminal (the drawer at the bottom).";
  return "";
}

/** Types a command into a session and waits for it to end, at most `seconds`: what it printed (cut to the end), and
 *  whether it ended. One that doesn't end within the time is left running; the mark is still looked for, so a next
 *  command can go in once it's through. */
export async function runIn(
  s: TermInfo,
  command: string,
  seconds: number,
  signal?: AbortSignal,
  chatId?: string,
): Promise<{ ended: boolean; ok?: boolean; out: string }> {
  const tag = crypto.randomBytes(4).toString("hex"),
    shell = shellOf(s),
    mark = new RegExp(`__AM_END_${tag}:(\\w*)`);
  let raw = "",
    settle: (v: { ended: boolean; ok?: boolean }) => void = () => {};
  const over = new Promise<{ ended: boolean; ok?: boolean }>((done) => {
    settle = done;
  });
  // (The tab wears the chat's mark while its command runs, and after it: who typed in it last.)
  const who = chatId ? { id: chatId, title: chatInfo(chatId)?.title || "A chat" } : null;
  const through = () => {
    running.delete(s.id);
    if (who) termUse(s.id, who, false);
  };
  running.set(s.id, { command, since: Date.now() });
  if (who) termUse(s.id, who, true);
  const untap = termTap(s.id, (chunk) => {
    if (chunk === null) {
      through();
      untap();
      return settle({ ended: true, ok: false });
    }
    raw = (raw + chunk).slice(-400_000);
    // (The mark comes last: only the end is looked through, so a command that prints a lot isn't read over and over.)
    const m = plain(raw.slice(-(chunk.length + 4000))).match(mark);
    if (m) {
      through();
      untap();
      settle({ ended: true, ok: m[1] ? /^(true|0)$/i.test(m[1]) : undefined });
    }
  });
  try {
    termType(s.id, typed(command, shell, tag));
  } catch (e) {
    through();
    untap();
    throw new Refused((e as Error).message);
  }
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<{ ended: boolean }>((done) => {
    timer = setTimeout(() => done({ ended: false }), seconds * 1000);
    signal?.addEventListener("abort", () => done({ ended: false }), { once: true });
  });
  const how = await Promise.race([over, late]);
  clearTimeout(timer);
  // What it printed: after the echo of the line typed (which ends where the mark's tag stands, written apart), up to
  // the mark.
  let out = plain(raw);
  const at = out.search(mark);
  if (at >= 0) out = out.slice(0, at);
  const echo = [...out.matchAll(new RegExp(`[^_]${tag}`, "g"))].at(-1);
  if (echo?.index !== undefined) {
    const nl = out.indexOf("\n", echo.index);
    out = nl >= 0 ? out.slice(nl + 1) : "";
  }
  out = out.replace(/^\s*\n/, "").trimEnd();
  // (What the shell shows before the mark's line: its prompt again, in cmd and PowerShell.)
  if (at >= 0) out = out.replace(/\n?(PS [^\n]*>|[A-Z]:\\[^\n]*>)\s*$/, "").trimEnd();
  return {
    ended: how.ended,
    ...("ok" in how && how.ok !== undefined ? { ok: how.ok } : {}),
    out:
      out.length > MOST_OUT ? `(…the first ${out.length - MOST_OUT} characters are cut)\n${out.slice(-MOST_OUT)}` : out,
  };
}

/** What the person is asked: the command whole, on a line of its own, and where it runs. */
export const question = (head: string, command: string, why: string) =>
  `${head}\n\n${command}${why ? `\n\n(Code mode's Auto would ask about it too: ${why.replace(/\.$/, "")}.)` : ""}`;

export function answer(
  s: TermInfo,
  command: string,
  r: { ended: boolean; ok?: boolean; out: string },
  seconds: number,
): OwnResult {
  const name = `"${s.title}" (id ${s.id})`;
  const printed = r.out ? `What it printed:\n${r.out}` : "It printed nothing.";
  if (!r.ended)
    return {
      text: `${command} is still running in the terminal ${name} after ${seconds} s: it was left running there. ${printed}\n\nterminal_read shows what it prints from now on; the user can stop it in the terminal (Ctrl+C) or close the terminal. Tell them it's still running.`,
    };
  return {
    text: `Ran ${command} in the terminal ${name}${r.ok === false ? "; it said it failed" : r.ok ? "; it said it succeeded" : ""}. ${printed}`,
  };
}
