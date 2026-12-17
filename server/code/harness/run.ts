// One turn of a chat in code mode (runCode): checks first, the session to go on with, and the chat's own record of
// what was answered and done.
import fs from "node:fs";
import path from "node:path";
import type { Queued } from "../../../shared/projects";
import { findClaude } from "../../claude";
import { afterTurn } from "../tests";
import { usedFolder } from "../workspace";
import type { CodeRun } from "./common";
import { howOf, reach } from "./models";
import { NoSession } from "./processes";
import { once } from "./turn/once";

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
