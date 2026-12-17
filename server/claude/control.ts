// Asking the CLI about itself without calling a model (a "control request"): its models, and the plan's limits.
import { spawn } from "node:child_process";
import os from "node:os";
import { findClaude, planEnv } from "./find";

/** The models offered when the CLI doesn't say which it has: its own names for them. */
const USUAL_MODELS: [id: string, name: string][] = [
  ["default", "Default"],
  ["opus", "Opus"],
  ["fable", "Fable"],
  ["sonnet", "Sonnet"],
  ["haiku", "Haiku"],
];
let modelsKept: { at: number; list: [string, string][] } | null = null;
/** The models this Claude Code offers, as it lists them itself (so a new one shows up by itself): [its name for the
 *  CLI, the name shown]. Asked every ten minutes at most. */
export async function claudeModels(): Promise<[id: string, name: string][]> {
  if (modelsKept && Date.now() - modelsKept.at < 10 * 60_000) return modelsKept.list;
  const said = await control("initialize");
  const list: [string, string][] = (Array.isArray(said?.models) ? said.models : [])
    .filter((m: any) => typeof m?.value === "string" && /^[\w.[\]-]{1,60}$/.test(m.value))
    // ("Default" says which model that is: "Default (Opus 5.5)".)
    .map((m: any): [string, string] => [
      m.value,
      m.value === "default"
        ? `Default${typeof m.description === "string" && m.description.includes("·") ? ` (${m.description.split("·")[0].trim()})` : ""}`
        : String(m.displayName || m.value),
    ]);
  if (list.length) modelsKept = { at: Date.now(), list };
  return list.length ? list : USUAL_MODELS;
}

/** Asks the CLI something about itself (a "control request", as the editor extensions do): it answers without calling
 *  a model, so it costs none of the limits. "get_usage": the plan's limits; "initialize": among other things its models. */
export function control(subtype: string): Promise<any> {
  return new Promise((resolve) => {
    const bin = findClaude();
    if (!bin) return resolve(null);
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(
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
        { cwd: os.tmpdir(), windowsHide: true, env: planEnv() },
      );
    } catch {
      return resolve(null);
    }
    let buf = "";
    const done = (u: any) => {
      clearTimeout(timer);
      child.kill();
      resolve(u);
    };
    const timer = setTimeout(() => done(null), 15_000);
    child.stdout!.on("data", (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const text = buf.slice(0, i);
        buf = buf.slice(i + 1);
        try {
          const ev = JSON.parse(text);
          if (ev.type === "control_response") return done(ev.response?.response || null);
        } catch {
          /* not JSON */
        }
      }
    });
    child.on("error", () => done(null));
    child.on("close", () => done(null));
    child.stdin!.on("error", () => {});
    // (The input stays open until the answer: closing it first ends the CLI before it has replied.)
    child.stdin!.write(`${JSON.stringify({ type: "control_request", request_id: subtype, request: { subtype } })}\n`);
  });
}
