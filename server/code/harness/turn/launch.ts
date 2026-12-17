// Starting the harness for a turn: pointed at the chat's model, with Archmarshal's own tools, the project's other
// folders and what's kept from the model, in the mode the chat is in, going on with its session.
import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { mcpFor, type Picture } from "../../mcp";
import { denySettings, type Scope, scopeOf } from "../../scope";
import type { CodeRun } from "../common";
import { scopes } from "../describe";
import { answerRoomOf, type How, howOf, pointAt } from "../models";
import { systemFor, toolsFor } from "../prompts";

/** What a start of the harness is: its process, and what was made for it (forget lets go of that). */
interface Launched {
  child: ChildProcessWithoutNullStreams;
  forget: () => void;
  scope: Scope;
  how: How;
  first: boolean;
  local: boolean;
}

/** Starts the harness. `onPicture`: a picture the chat's browser took, for a model that isn't given it with the
 *  tool's answer. An error: it couldn't be started. */
export function launch(
  r: CodeRun,
  bin: string,
  resume: string | undefined,
  onPicture: (p: Picture) => void,
): Launched | Error {
  const { env, args: modelArgs } = pointAt(r.found),
    how = howOf(r.found.provider)!,
    first = how === "plan" || how === "anthropic",
    local = how === "strata" || how === "ollama";
  // Auto ("edits"): with a Claude model, Claude Code's own auto mode, whose safety check runs on Anthropic's servers.
  // Another model can't have that: there the harness's "accept edits" asks about the rest, and that is judged here,
  // by the same rules (code/autocheck.ts).
  const ownAuto = r.allow === "edits" && first;
  // Archmarshal's own tools (code/mcp.ts), by an address made for this run: a browser for every chat, the project's
  // other chats for a chat in a project, the loop's for a chat in Keep going.
  // (Only Anthropic's own servers are known to pass a picture on that stands in a tool's answer: Strata drops it
  // there, while its model reads pictures in a message. For the others the browser's pictures are given to the
  // model as a message of the app's own, queued just before the tool answers so that it arrives with the answer.)
  const mcp = mcpFor(r.chat.id, r.research, first ? undefined : onPicture);
  let mcpFile = "";
  if (mcp) {
    mcpFile = path.join(os.tmpdir(), `archmarshal-mcp-${crypto.randomUUID()}.json`);
    fs.writeFileSync(mcpFile, JSON.stringify({ mcpServers: { archmarshal: { type: "http", url: mcp.url } } }));
  }
  // A project's other folders are the harness's too, and what's kept from the model is refused by its own rules.
  const scope = scopeOf(r.chat, r.folder),
    deny = denySettings(scope);
  scopes.set(path.resolve(r.folder).toLowerCase(), scope);
  let settingsFile = "";
  if (deny) {
    settingsFile = path.join(os.tmpdir(), `archmarshal-settings-${crypto.randomUUID()}.json`);
    fs.writeFileSync(settingsFile, JSON.stringify(deny));
  }
  const args = [
    "-p",
    "--input-format",
    "stream-json",
    "--output-format",
    "stream-json",
    "--verbose",
    "--include-partial-messages",
    "--strict-mcp-config",
    "--replay-user-messages",
    // (Keep going: the harness asks about everything but reading, and what's usual work is decided here, code/policy.
    // Its own "accept edits" would also let through edits in the project's other folders, which aren't the chat's copy.)
    "--permission-prompt-tool",
    "stdio",
    "--permission-mode",
    r.allow === "all"
      ? "bypassPermissions"
      : ownAuto
        ? "auto"
        : r.allow === "edits"
          ? "acceptEdits"
          : r.allow === "plan"
            ? "plan"
            : "default",
    // (Searching the web is done by Anthropic's servers: only they have it.)
    // (And in plan mode the harness only starts helpers after a safety check that its own service does: without it
    // every helper is refused, so there are none.)
    "--tools",
    toolsFor(r.allow, first, local),
    "--append-system-prompt",
    systemFor(r.chat, r.allow, !!mcp, local, scope, answerRoomOf(r.found.provider)),
    ...modelArgs,
    ...(mcpFile ? ["--mcp-config", mcpFile] : []),
    ...scope.extras.flatMap((e) => ["--add-dir", e.path]),
    ...(settingsFile ? ["--settings", settingsFile] : []),
    ...(resume ? ["--resume", resume] : []),
    // (A copy of the session, cut after an earlier answer: an earlier message sent anew, a chat continued in a new one.)
    ...(resume && r.chat.code?.fork
      ? ["--fork-session", ...(r.chat.code.fork.at ? ["--resume-session-at", r.chat.code.fork.at] : [])]
      : []),
  ];
  let child: ChildProcessWithoutNullStreams;
  const forget = () => {
    mcp?.done();
    if (mcpFile) fs.rm(mcpFile, () => {});
    if (settingsFile) fs.rm(settingsFile, () => {});
  };
  try {
    child = spawn(bin, args, { cwd: r.folder, windowsHide: true, env, detached: process.platform !== "win32" });
  } catch (e) {
    forget();
    return new Error(`Claude Code couldn't be started: ${(e as Error).message}`);
  }
  return { child, forget, scope, how, first, local };
}
