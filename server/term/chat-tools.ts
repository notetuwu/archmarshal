// For a chat's own tools (server/own/terminals/): the same sessions and kept terminals the page has.
// Nothing here reads or hands on a kept password, and nothing makes or changes an SSH terminal.
import crypto from "node:crypto";
import type { SavedTerm, TermInfo } from "../../shared/term";
import { readSaved, savedFrom, writeSaved } from "./saved";
import { info, sessions, start } from "./sessions";
import { Bad, shells } from "./shells";

export const termShells = () => shells().map(({ id, label }) => ({ id, label }));
export const termKept = (): SavedTerm[] => readSaved();
export const termSessions = (): TermInfo[] => [...sessions.values()].map(info);
/** Opens a session as the drawer's + or a kept one's click does (its tab shows up in the drawer). */
export function termOpen(b: { savedId?: string; shell?: string; folder?: string }): TermInfo {
  try {
    return info(start(b));
  } catch (e) {
    throw e instanceof Bad ? new Error(e.message) : e;
  }
}
/** Keeps a shell in a folder in the left bar, as the drawer's save button does. Only a shell on this computer. */
export function termKeep(b: { name?: string; shell?: string; folder?: string }): SavedTerm {
  try {
    const list = readSaved(),
      s = savedFrom({ kind: "local", name: b.name, shell: b.shell, folder: b.folder }, crypto.randomUUID());
    if (list.some((e) => e.name === s.name)) throw new Bad(`A terminal is already kept as "${s.name}".`);
    list.push(s);
    writeSaved(list);
    return s;
  } catch (e) {
    throw e instanceof Bad ? new Error(e.message) : e;
  }
}
/** The last of a session's output, as it came (with the terminal's own escape codes). */
export function termOutput(id: string): string | null {
  const s = sessions.get(id);
  return s ? Buffer.concat(s.chunks).toString("utf8") : null;
}
/** Types into a session, as keys pressed in it. */
export function termType(id: string, text: string) {
  const s = sessions.get(id);
  if (!s || !s.alive) throw new Error("That terminal isn't running (any more).");
  s.pty.write(text);
}
/** Marks the chat that runs a command in a session (busy), or ran the last one (not busy): the tab shows it. */
export function termUse(id: string, chat: { id: string; title: string }, busy: boolean) {
  const s = sessions.get(id);
  if (s) s.chat = { id: chat.id, title: chat.title, busy };
}
/** Reads a session's output as it comes; null once it ended. Returns how to stop reading. */
export function termTap(id: string, read: (text: string | null) => void): () => void {
  const s = sessions.get(id);
  if (!s) throw new Error("That terminal is gone.");
  s.taps.add(read);
  return () => {
    s.taps.delete(read);
  };
}
