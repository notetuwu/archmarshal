// Archmarshal's own tools: its terminals (server/term.ts, the drawer at the bottom of the page and the ones kept in the
// left bar). Seeing them, opening one (a shell in a folder, or a kept one, SSH included), keeping a shell in the left
// bar, running a command in one and reading what it printed.
//
// A command is asked with the command itself and where it runs (the folder, or the other computer by name for SSH),
// unless the chat's mode lets it through (a code chat's own mode too): Auto a new shell's command that code mode's
// reading finds nothing against (changing files only in the chat's own folder), and in an open terminal, SSH included,
// one it finds only reads; Bypass any. Before it's asked it goes through code mode's reading (server/code/policy.ts): what is
// refused there in every mode (ending programs by their name) is refused here; what code mode's Auto would ask about
// is said in the question. A command that doesn't end within its time is left running, and the answer says so.
//
// Never offered: making or changing an SSH terminal, its address, user, keys or passwords (term-secrets.json is never
// read here); a second way to run commands for a code chat, which has its own shell (so "code" runs commands only in a
// terminal of the drawer it names, one the user told it to work in, an SSH one say).
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { SavedTerm, TermInfo } from "../../shared/term";
import { endsOthers, judgeCommand } from "../code/policy";
import { hidden, scopeOf } from "../code/scope";
import { readProject } from "../projects";
import { readChat } from "../store";
import {
  termKeep,
  termKept,
  termOpen,
  termOutput,
  termSessions,
  termShells,
  termTap,
  termType,
  termUse,
} from "../term";
import type { Kind, OwnResult, OwnTool, Proposal } from "./tools";
import { Refused } from "./where";

const str = (description: string) => ({ type: "string", description });
const text = (v: unknown, max = 200) =>
  typeof v === "string"
    ? v
        .replace(/[\u0000-\u001f]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max)
    : "";
const sshOf = (k: SavedTerm) => `${k.user}@${k.host}${k.port ? `:${k.port}` : ""}`;

/** How much of what a command printed comes back to the model, and how long it may run at most. */
const MOST_OUT = 12_000,
  MOST_WAIT = 300;

// ---- What a terminal printed, as plain text ----------------------------------------------------------------------------

/** A terminal's output as it would read on screen, roughly: its escape codes (colours, the cursor) taken out, a jump of
 *  the cursor to a line made a new line, a move to the right made spaces, and a line that was written over (\r) as it
 *  ended up. */
export function plain(raw: string): string {
  const s = raw
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "")
    .replace(/\x1b\[[0-9;?]*[Hf]/g, "\n")
    .replace(/\x1b\[(\d*)C/g, (_, n) => " ".repeat(Math.min(200, Number(n) || 1)))
    .replace(/\x1b\[[0-9;?<>=!]*[A-Za-z@`]/g, "")
    .replace(/\x1b[()*+][A-Za-z0-9]/g, "")
    .replace(/\x1b[=>78DEMNOc]/g, "")
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "");
  return s
    .split("\n")
    .map((line) => {
      const parts = line.split("\r").filter((p) => p.length);
      return (parts.at(-1) ?? "").trimEnd();
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n");
}

// ---- Which terminal they mean ----------------------------------------------------------------------------------------

type Shell = "ps" | "cmd" | "posix";
/** What a session's shell reads commands as: PowerShell, cmd, or a POSIX shell (Git Bash, a shell off Windows, and
 *  the other computer at the end of SSH). */
const shellOf = (s: TermInfo): Shell =>
  s.kind === "ssh"
    ? "posix"
    : s.shell === "powershell" || s.shell === "pwsh"
      ? "ps"
      : s.shell === "cmd"
        ? "cmd"
        : "posix";
const keptOf = (s: TermInfo) => (s.savedId ? termKept().find((k) => k.id === s.savedId) : undefined);
/** Where a session runs, as the person reads it. */
function whereOf(s: TermInfo): string {
  if (s.kind === "ssh") {
    const k = keptOf(s);
    return k ? `on the computer ${k.host} (as ${k.user}, over SSH)` : "on another computer, over SSH";
  }
  return `in ${s.folder}`;
}

/** An open terminal: its id, or its title when only one has it. */
function session(said: unknown): TermInfo {
  const q = text(said, 120),
    all = termSessions().filter((s) => s.alive);
  if (!q) throw new Refused("Say which terminal: its id (terminals_list).");
  const low = q.toLowerCase();
  const hit =
    all.find((s) => s.id === q) || all.filter((s) => s.title.toLowerCase() === low).find((_, i, l) => l.length === 1);
  if (!hit)
    throw new Refused(
      all.some((s) => s.title.toLowerCase() === low)
        ? `More than one terminal is called "${q}": give its id (terminals_list).`
        : `No open terminal is "${q}". terminals_list shows the open ones.`,
    );
  return hit;
}
/** A kept terminal: its id or its name. */
function kept(said: unknown): SavedTerm {
  const q = text(said, 120),
    all = termKept();
  if (!q) throw new Refused("Say which kept terminal: its name (terminals_list).");
  const hit = all.find((k) => k.id === q) || all.find((k) => k.name.toLowerCase() === q.toLowerCase());
  if (!hit) throw new Refused(`No terminal is kept as "${q}". terminals_list shows the kept ones.`);
  return hit;
}
/** A shell found here: its id or its name; none said, the first (PowerShell on Windows). */
function shellPick(said: unknown) {
  const q = text(said, 60).toLowerCase(),
    all = termShells();
  if (!all.length) throw new Refused("No shell was found on this computer.");
  if (!q) return all[0];
  const hit =
    all.find((s) => s.id === q || s.label.toLowerCase() === q) || all.find((s) => s.label.toLowerCase().includes(q));
  if (!hit)
    throw new Refused(
      `There is no shell "${q}" here. The shells: ${all.map((s) => `${s.label} (${s.id})`).join(", ")}.`,
    );
  return hit;
}
/** A folder on this computer that's there: the full path, made plain. */
function folderPick(said: unknown): string {
  const raw = typeof said === "string" ? said.trim() : "";
  if (!raw) throw new Refused("Say the folder, as a full path.");
  if (!path.isAbsolute(raw) || raw.includes("\0"))
    throw new Refused(
      `Give the folder as a full path (like C:\\Users\\you\\code\\invoices), not "${raw.slice(0, 120)}".`,
    );
  if (process.platform === "win32" && /^[\\/]{2}/.test(raw))
    throw new Refused("A network or device path can't be a terminal's folder here.");
  let folder = path.resolve(raw);
  if (process.platform === "win32") folder = folder.replace(/^[a-z]:/, (d) => d.toUpperCase());
  let dir = false;
  try {
    dir = fs.statSync(folder).isDirectory();
  } catch {
    /* not there */
  }
  if (!dir) throw new Refused(`${folder} isn't a folder on this computer.`);
  return folder;
}

/** The folder of a new shell: the one given, or with none given the chat's own folder (its project's), else the home
 *  folder. (A model asked for a plain curl used to be refused, and then asked the user for a folder.) */
function folderOr(said: unknown, chatId: string): string {
  if (typeof said === "string" && said.trim()) return folderPick(said);
  return ownFolder(chatId) || folderPick(os.homedir());
}
/** The chat's own folder (its project's); "" when it has none, or it's gone. */
function ownFolder(chatId: string): string {
  const c = readChat(chatId),
    own = c?.place?.path || c?.code?.folder || (c?.project && readProject(c.project)?.folder) || "";
  try {
    return own ? folderPick(own) : "";
  } catch {
    return "";
  }
}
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
function readsOnly(command: string, shell: Shell, folder: string): boolean {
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

// ---- Running a command in one ------------------------------------------------------------------------------------------

/** The commands a chat runs right now, by session: one at a time in a terminal. */
const running = new Map<string, { command: string; since: number }>();

/** The terminals a chat opened for its commands, by chat: the next command without a terminal named goes into one of
 *  them that's free (same shell, still open, nothing running), so a chat keeps one tab rather than one per command. A
 *  second opens only while the first is busy (a long copy left running). */
const ownTerms = new Map<string, string[]>();
function freeOwn(chatId: string, shellId: string): TermInfo | undefined {
  const open = termSessions(),
    ids = (ownTerms.get(chatId) || []).filter((id) => open.some((s) => s.id === id && s.alive));
  ownTerms.set(chatId, ids);
  return ids
    .map((id) => open.find((s) => s.id === id)!)
    .find((s) => s.kind === "local" && s.shell === shellId && !busy(s));
}
function noteOwn(chatId: string, s: TermInfo) {
  ownTerms.set(chatId, [...(ownTerms.get(chatId) || []), s.id]);
}
/** The command, first going to `folder` (a terminal used before may have moved on): it runs where it was judged. */
function inFolder(command: string, shell: Shell, folder: string): string {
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
function busy(s: TermInfo): string {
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
  const who = chatId ? { id: chatId, title: readChat(chatId)?.title || "A chat" } : null;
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

/** What the person is asked: the command whole, on a line of its own, and where it runs. */
const question = (head: string, command: string, why: string) =>
  `${head}\n\n${command}${why ? `\n\n(Code mode's Auto would ask about it too: ${why.replace(/\.$/, "")}.)` : ""}`;

function answer(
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

// ---- The tools ---------------------------------------------------------------------------------------------------------

const list: OwnTool = {
  name: "terminals_list",
  label: ["Look at the terminals", "Looking at the terminals", "Looked at the terminals"],
  kinds: ["chat", "code", "talk"],
  risk: "reads",
  description:
    "Archmarshal's terminals: the ones kept in the left bar (a shell in a folder, or SSH to another computer), the ones open in the terminal drawer at the bottom of the page (each with its id, its shell, where it started, and whether a command of a chat still runs in it), and the shells found on this computer.",
  parameters: { type: "object", properties: {} },
  run: async () => {
    const keptList = termKept().map(
      (k) =>
        `- "${k.name}" (id ${k.id}): ${k.kind === "ssh" ? `SSH to ${sshOf(k)}` : `${termShells().find((s) => s.id === k.shell)?.label || "the first shell"} in ${k.folder || "the home folder"}`}`,
    );
    const open = termSessions().map(
      (s) =>
        `- "${s.title}" (id ${s.id}): ${s.kind === "ssh" ? `SSH ${whereOf(s).replace(/^on /, "to ")}` : `${termShells().find((x) => x.id === s.shell)?.label || "a shell"}, started in ${s.folder}`}${s.alive ? (running.has(s.id) ? ", a command of a chat runs in it" : "") : `, ended${s.exitCode !== undefined ? ` (exit code ${s.exitCode})` : ""}`}`,
    );
    return {
      text: `Kept in the left bar:\n${keptList.join("\n") || "(none)"}\n\nOpen in the terminal drawer:\n${open.join("\n") || "(none)"}\n\nShells on this computer: ${
        termShells()
          .map((s) => `${s.label} (${s.id})`)
          .join(", ") || "none found"
      }.`,
    };
  },
};

const open: OwnTool = {
  name: "terminal_open",
  label: ["Open a terminal", "Opening a terminal", "Opened a terminal"],
  kinds: ["chat", "code", "talk"],
  risk: "changes the computer",
  about: (a) => text(a.kept) || text(a.folder, 300),
  description:
    "Opens a terminal in the drawer at the bottom of the page: a kept one (by its name; an SSH one connects to its computer, and the user types its password there themselves), or a new shell in a folder. The user is asked first. It doesn't open the drawer for them: say it's there (Ctrl+` opens it).",
  parameters: {
    type: "object",
    properties: {
      kept: str("The name of a terminal kept in the left bar (terminals_list). Left out: a new shell."),
      folder: str(
        "For a new shell: the folder it starts in, as a full path. Left out: this chat's folder, or the home folder; don't ask the user for one.",
      ),
      shell: str(
        "For a new shell: which one (powershell, pwsh, gitbash, cmd; terminals_list lists them). Left out: the first found, PowerShell on Windows.",
      ),
    },
  },
  run: async (a, ctx): Promise<Proposal> => {
    if (text(a.kept)) {
      const k = kept(a.kept);
      return {
        ...(k.kind === "ssh" ? {} : { free: "edits" as const }),
        ask:
          k.kind === "ssh"
            ? `Open the kept terminal "${k.name}": SSH to the computer ${k.host} as ${k.user}${k.port ? ` on port ${k.port}` : ""}?`
            : `Open the kept terminal "${k.name}" (${termShells().find((s) => s.id === k.shell)?.label || "the first shell"} in ${k.folder || "the home folder"})?`,
        go: async () => {
          const now = termKept().find((x) => x.id === k.id);
          if (!now || JSON.stringify(now) !== JSON.stringify(k))
            throw new Refused(
              "That kept terminal changed or is gone since the user was asked: nothing was opened. Ask again.",
            );
          const s = termOpen({ savedId: k.id });
          return {
            text: `Opened "${s.title}" (id ${s.id}) in the terminal drawer at the bottom of the page${k.kind === "ssh" ? `, connecting to ${k.host}: if it asks for a password, the user types it there (or presses Enter if one is kept), never you` : ""}. Tell the user it's there (Ctrl+\` opens the drawer); don't open it for them.`,
          };
        },
      };
    }
    const folder = folderOr(a.folder, ctx.chatId),
      sh = shellPick(a.shell);
    return {
      free: "edits",
      ask: `Open a new ${sh.label} terminal in ${folder}?`,
      go: async () => {
        const s = termOpen({ shell: sh.id, folder: folderPick(folder) });
        return {
          text: `Opened a ${sh.label} terminal (id ${s.id}) in ${s.folder}, in the terminal drawer at the bottom of the page. Tell the user it's there (Ctrl+\` opens the drawer); don't open it for them.`,
        };
      },
    };
  },
};

const keep: OwnTool = {
  name: "terminal_keep",
  label: ["Keep a terminal in the left bar", "Keeping a terminal in the left bar", "Kept a terminal in the left bar"],
  kinds: ["chat", "code", "talk"],
  risk: "changes Archmarshal",
  about: (a) => text(a.name) || text(a.folder, 300),
  description:
    "Keeps a shell in a folder in the left bar under Terminals, to open with a click from any page: a new entry (folder, shell, name), or an open terminal of this computer as it is (terminal). The user is asked first. SSH terminals aren't kept this way: the user adds those themselves (the + of Terminals in the left bar).",
  parameters: {
    type: "object",
    properties: {
      name: str("Its name in the left bar. Left out: the shell's name."),
      folder: str("The folder it starts in, as a full path."),
      shell: str("Which shell (powershell, pwsh, gitbash, cmd; terminals_list lists them). Left out: the first found."),
      terminal: str("Or: an open terminal's id (terminals_list), kept with its shell and folder."),
    },
  },
  run: async (a): Promise<OwnResult | Proposal> => {
    let shell: { id: string; label: string }, folder: string;
    if (text(a.terminal)) {
      const s = session(a.terminal);
      if (s.kind === "ssh")
        throw new Refused(
          "An SSH terminal isn't kept by a chat: the user adds one themselves (the + of Terminals in the left bar).",
        );
      shell = shellPick(s.shell);
      folder = folderPick(s.folder);
    } else {
      folder = folderPick(a.folder);
      shell = shellPick(a.shell);
    }
    const name = text(a.name, 60) || shell.label;
    const same = termKept().find((k) => k.name === name);
    if (same) {
      if (
        same.kind === "local" &&
        same.shell === shell.id &&
        same.folder &&
        path.resolve(same.folder).toLowerCase() === folder.toLowerCase()
      )
        return { text: `It's kept already, as "${name}" in the left bar.` };
      throw new Refused(`A terminal is already kept as "${name}": give it another name.`);
    }
    return {
      ask: `Keep "${name}" in the left bar under Terminals: ${shell.label} in ${folder}?`,
      go: async () => {
        let k: SavedTerm;
        try {
          k = termKeep({ name, shell: shell.id, folder });
        } catch (e) {
          throw new Refused(`${(e as Error).message} Nothing was kept.`);
        }
        return {
          text: `"${k.name}" is kept in the left bar under Terminals (${shell.label} in ${folder}); a click opens it from any page. Tell the user in a sentence.`,
        };
      },
    };
  },
};

const run: OwnTool = {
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

const read: OwnTool = {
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

export const terminalTools: OwnTool[] = [list, open, keep, run, read];

/** When to use them, for the system prompt of a chat of `kind`. */
export function terminalsGuide(kind: Kind): string {
  return kind === "code"
    ? "Its terminals: see the drawer's and the left bar's (terminals_list), open one for the user (terminal_open), keep a shell in a folder in the left bar (terminal_keep). Run commands with your own shell tool, not in these; only when the user tells you to work in one of them (an SSH terminal to a server, say) run commands there with terminal_run (terminal: its name or id) and read it with terminal_read."
    : "Its terminals: see them (terminals_list), open one (terminal_open), run a command in one and read what it printed (terminal_run, for anything a command can do, like a curl, or opening a page in the user's browser with Start-Process 'https://…'; never say you can't run commands; terminal_read for one left running), keep a shell in a folder in the left bar (terminal_keep). Passwords, SSH addresses and keys are the user's: never ask for them, type them or keep them.";
}
