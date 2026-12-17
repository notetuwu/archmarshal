// The page's side of Mail's desk (shared/mail-desk.ts, server/mail-desk.ts): it hears what the chat's mail tools ask
// Mail to do (they come with the activity events, src/Activity.tsx, as a "mail-desk" window event: no connection of
// their own), and tells the server what Mail shows. The App listens from the moment an account is connected (so a
// command can load Mail and bring it to the front); MailView takes the commands once it's there, including the ones
// that came before it was.
import type { DeskAck, DeskCommand, DeskState } from "../shared/mail-desk";
import { post } from "./api";

let taker: ((cmd: DeskCommand) => void) | null = null;
const early: DeskCommand[] = [];

/** Starts listening; `onCommand` hears each command first (the App: load Mail, bring it to the front). */
export function listenDesk(onCommand: (cmd: DeskCommand) => void): () => void {
  const on = (e: Event) => {
    const cmd = (e as CustomEvent<DeskCommand>).detail;
    if (!cmd || typeof cmd !== "object" || typeof cmd.id !== "number") return;
    onCommand(cmd);
    if (taker) taker(cmd);
    else if (early.push(cmd) > 20) early.shift();
  };
  window.addEventListener("mail-desk", on);
  return () => window.removeEventListener("mail-desk", on);
}
/** MailView takes the commands (those that came before it was there first). */
export function takeDesk(fn: (cmd: DeskCommand) => void): () => void {
  taker = fn;
  for (const cmd of early.splice(0)) fn(cmd);
  return () => {
    if (taker === fn) taker = null;
  };
}
/** What Mail shows now, and the answer to a command. */
export const tellDesk = (b: { state?: Partial<DeskState>; ack?: DeskAck }) => post("/api/mail/desk", b).catch(() => {});
