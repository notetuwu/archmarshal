// Which terminal, kept terminal, shell or folder a model means.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { SavedTerm, TermInfo } from "../../../shared/term";
import { readProject } from "../../projects";
import { readChat } from "../../store";
import { termKept, termSessions, termShells } from "../../term";
import { Refused } from "../where";
import { text } from "./helpers";

// ---- Which terminal they mean ----------------------------------------------------------------------------------------

export type Shell = "ps" | "cmd" | "posix";
/** What a session's shell reads commands as: PowerShell, cmd, or a POSIX shell (Git Bash, a shell off Windows, and
 *  the other computer at the end of SSH). */
export const shellOf = (s: TermInfo): Shell =>
  s.kind === "ssh"
    ? "posix"
    : s.shell === "powershell" || s.shell === "pwsh"
      ? "ps"
      : s.shell === "cmd"
        ? "cmd"
        : "posix";
export const keptOf = (s: TermInfo) => (s.savedId ? termKept().find((k) => k.id === s.savedId) : undefined);
/** Where a session runs, as the person reads it. */
export function whereOf(s: TermInfo): string {
  if (s.kind === "ssh") {
    const k = keptOf(s);
    return k ? `on the computer ${k.host} (as ${k.user}, over SSH)` : "on another computer, over SSH";
  }
  return `in ${s.folder}`;
}

/** An open terminal: its id, or its title when only one has it. */
export function session(said: unknown): TermInfo {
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
export function kept(said: unknown): SavedTerm {
  const q = text(said, 120),
    all = termKept();
  if (!q) throw new Refused("Say which kept terminal: its name (terminals_list).");
  const hit = all.find((k) => k.id === q) || all.find((k) => k.name.toLowerCase() === q.toLowerCase());
  if (!hit) throw new Refused(`No terminal is kept as "${q}". terminals_list shows the kept ones.`);
  return hit;
}
/** A shell found here: its id or its name; none said, the first (PowerShell on Windows). */
export function shellPick(said: unknown) {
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
export function folderPick(said: unknown): string {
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
export function folderOr(said: unknown, chatId: string): string {
  if (typeof said === "string" && said.trim()) return folderPick(said);
  return ownFolder(chatId) || folderPick(os.homedir());
}
/** The chat's own folder (its project's); "" when it has none, or it's gone. */
export function ownFolder(chatId: string): string {
  const c = readChat(chatId),
    own = c?.place?.path || c?.code?.folder || (c?.project && readProject(c.project)?.folder) || "";
  try {
    return own ? folderPick(own) : "";
  } catch {
    return "";
  }
}
