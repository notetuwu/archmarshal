// The harness's own commands a chat can be sent (/init, /code-review, a skill or command of the person's or the
// folder's), asked of the harness itself and kept for a while.
import path from "node:path";
import { findClaude } from "../../claude";
import { type CodeRun, short } from "./common";
import { howOf, pointAt } from "./models";
import { side } from "./processes";

/** A command of the harness's own that a chat can be sent ("/init", "/code-review", a skill or command of the
 *  person's or the folder's). */
export interface HarnessCommand {
  name: string;
  about: string;
  hint?: string;
  own?: true;
}
/** Of the harness's built-in commands, the ones that are a task for the model in the folder (the others are for its
 *  own terminal: its settings, its windows, its account). */
const TASKS = new Set(["init", "code-review", "security-review", "simplify", "verify", "debug", "run"]);
const commandsKept = new Map<string, { at: number; list: Promise<HarnessCommand[]> }>();

/** The commands a chat in this folder can send to the harness with this model: asked of the harness itself (it lists
 *  them without calling a model), every five minutes at most. */
export function harnessCommands(folder: string, found: CodeRun["found"]): Promise<HarnessCommand[]> {
  const bin = findClaude(),
    how = howOf(found.provider);
  if (!bin || !how) return Promise.resolve([]);
  // (A model that isn't the plan's has the harness's own config folder: the same commands whichever it is.)
  const key = `${how === "plan" ? "plan" : "own"}\n${path.resolve(folder).toLowerCase()}`,
    had = commandsKept.get(key);
  if (had && Date.now() - had.at < 5 * 60_000) return had.list;
  const list = new Promise<HarnessCommand[]>((resolve) => {
    let said: HarnessCommand[] | null = null;
    const timer = setTimeout(() => resolve(said || []), 20_000);
    try {
      const h = side(
        bin,
        [
          "-p",
          "--input-format",
          "stream-json",
          "--output-format",
          "stream-json",
          "--verbose",
          "--no-session-persistence",
          "--strict-mcp-config",
          "--tools",
          "",
        ],
        folder,
        pointAt(found).env,
        undefined,
        (ev, _write, end) => {
          if (ev.type !== "control_response") return;
          const all: any[] = Array.isArray(ev.response?.response?.commands) ? ev.response.response.commands : [];
          said = all
            .filter(
              (c) => typeof c?.name === "string" && /^[\w:.-]{1,60}$/.test(c.name) && (!c.builtin || TASKS.has(c.name)),
            )
            .map((c): HarnessCommand => ({
              name: c.name,
              about: short(String(c.menuDescription || c.description || ""), 150),
              ...(typeof c.argumentHint === "string" && c.argumentHint ? { hint: short(c.argumentHint, 60) } : {}),
              ...(c.builtin ? {} : { own: true as const }),
            }));
          end();
        },
        () => {
          clearTimeout(timer);
          if (!said) commandsKept.delete(key);
          resolve(said || []);
        },
      );
      h.write({ type: "control_request", request_id: "initialize", request: { subtype: "initialize" } });
    } catch {
      clearTimeout(timer);
      commandsKept.delete(key);
      resolve([]);
    }
  });
  commandsKept.set(key, { at: Date.now(), list });
  return list;
}
