// Claude Code as a place models come from: the CLI on this computer (`claude -p`), which answers with the person's
// Claude plan, so no API key is needed. One call is one answer, as with the other providers: the CLI is started with
// none of its own tools and no session, told what the assistant is and which tools the chat has, and given the
// conversation. Claude Code has no way to be handed tools for a single answer, so the tools are described in the
// system prompt and the model asks for one in a small block of text, which is read here and never shown.
// Also: the plan's limits as Claude Code's own /usage shows them. Finding the CLI and reading the limits are the trip
// planner's (its server/ai/claude-bin.ts and claude-usage.ts), moved here.
import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ModelMessage } from "../shared/types";
import type { Answer, ToolDef } from "./ai";

// ---- Finding the CLI -------------------------------------------------------------------------------------------------

let found: { bin: string | null; at: number } | null = null;
/** The CLI: CLAUDE_BIN, the PATH, the usual install folders, then the one that comes with the VS Code extension.
 *  Remembered: found for as long as it's there, not found for half a minute (it may be installed meanwhile). */
export function findClaude(): string | null {
  // (Found: kept while the file is still there. The one that comes with the VS Code extension goes when that updates.)
  if (found && (found.bin ? fs.existsSync(found.bin) || !!process.env.CLAUDE_BIN : Date.now() - found.at < 30_000))
    return found.bin;
  found = { bin: lookUp(), at: Date.now() };
  return found.bin;
}
function lookUp(): string | null {
  if (process.env.CLAUDE_BIN) return process.env.CLAUDE_BIN;
  try {
    const out = execFileSync(process.platform === "win32" ? "where" : "which", ["claude"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
      timeout: 5000,
    })
      .split(/\r?\n/)
      .filter(Boolean);
    const exe = out.find((p) => /\.exe$/i.test(p)) || out[0];
    if (exe) return exe;
  } catch {
    /* not on the PATH */
  }
  const home = os.homedir();
  const usual =
    process.platform === "win32"
      ? [path.join(home, ".local", "bin", "claude.exe"), path.join(home, ".claude", "local", "claude.exe")]
      : [
          path.join(home, ".local", "bin", "claude"),
          path.join(home, ".claude", "local", "claude"),
          "/opt/homebrew/bin/claude",
          "/usr/local/bin/claude",
        ];
  const hit = usual.find((p) => fs.existsSync(p));
  if (hit) return hit;
  const extDir = path.join(home, ".vscode", "extensions");
  try {
    const bin = process.platform === "win32" ? "claude.exe" : "claude";
    return (
      fs
        .readdirSync(extDir)
        .filter((d) => d.startsWith("anthropic.claude-code-"))
        .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
        .map((d) => path.join(extDir, d, "resources", "native-binary", bin))
        .find((p) => fs.existsSync(p)) || null
    );
  } catch {
    return null;
  }
}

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

/** The plan's login, never an API key from the environment (that would be billed per use). */
function planEnv() {
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY;
  delete env.ANTHROPIC_AUTH_TOKEN;
  return env;
}

// ---- One answer ------------------------------------------------------------------------------------------------------

const OPEN = "<tool_call>",
  CLOSE = "</tool_call>";
const toolGuide = (tools: ToolDef[]) => `

# Tools
You can call the tools below. To call one, write a block exactly like this, with the JSON on one line:
${OPEN}{"name": "tool_name", "args": {"key": "value"}}${CLOSE}
You may write a short sentence before it, and several blocks to call several tools at once. After the blocks, stop: the results come in the next message, and you go on from there. Never write a tool's result yourself, and never mention this format to the user. Without a block, your reply is the final answer.

${tools.map((t) => `## ${t.name}\n${t.description}\nArguments (JSON Schema): ${JSON.stringify(t.parameters)}`).join("\n\n")}`;

/** The conversation as one text for the CLI (it takes a prompt, not a list of messages). */
function transcript(messages: ModelMessage[]): string {
  if (messages.length === 1 && messages[0].role === "user") return messages[0].content;
  const said = messages.map((m) =>
    m.role === "user"
      ? `[User]\n${m.content}${m.images?.length ? `\n(${m.images.length} picture${m.images.length === 1 ? "" : "s"} attached${m === messages.at(-1) ? "" : ", no longer shown"})` : ""}`
      : m.role === "tool"
        ? `[Result of ${m.toolName || "the tool"}]\n${m.content}`
        : `[Assistant]\n${m.content}${(m.toolCalls || []).map((c) => `\n${OPEN}${JSON.stringify({ name: c.name, args: c.args })}${CLOSE}`).join("")}`,
  );
  return `The conversation so far:\n\n${said.join("\n\n")}\n\nWrite the assistant's next reply.`;
}

interface Ask {
  model: string;
  messages: ModelMessage[];
  tools: ToolDef[];
  signal: AbortSignal;
  onText: (delta: string) => void;
  onThinking: (delta: string) => void;
}

export function askClaude(a: Ask): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const bin = findClaude();
    if (!bin)
      return reject(
        new Error(
          "Claude Code wasn't found on this computer. Install it (claude.com/claude-code) and sign in, or set CLAUDE_BIN to its path.",
        ),
      );
    const system =
      a.messages
        .filter((m) => m.role === "system")
        .map((m) => m.content)
        .join("\n\n") + (a.tools.length ? toolGuide(a.tools) : "");
    const rest = a.messages.filter((m) => m.role !== "system"),
      last = rest.at(-1);
    // (The system prompt goes in a file: with the tools in it, it can be longer than a command line may be.)
    const file = path.join(os.tmpdir(), `portal-claude-${crypto.randomUUID()}.txt`);
    fs.writeFileSync(file, system || "You are a helpful assistant.");
    const args = [
      "-p",
      "--input-format",
      "stream-json",
      "--output-format",
      "stream-json",
      "--verbose",
      "--include-partial-messages",
      "--tools",
      "",
      "--no-session-persistence",
      "--strict-mcp-config",
      "--system-prompt-file",
      file,
    ];
    if (a.model && a.model !== "default") args.push("--model", a.model);
    const child = spawn(bin, args, { cwd: os.tmpdir(), windowsHide: true, env: planEnv() });

    let buf = "",
      stderr = "",
      all = "",
      shown = 0,
      result: any = null,
      settled = false;
    const finish = (work: () => void) => {
      if (settled) return;
      settled = true;
      fs.rm(file, () => {});
      a.signal.removeEventListener("abort", stop);
      forgetPlanUsage();
      work();
    };
    const stop = () => {
      child.kill();
      finish(() => reject(new Error("Cancelled")));
    };
    a.signal.addEventListener("abort", stop);
    /** What may be shown of the text so far: everything before a tool block, and not the start of one still arriving. */
    const show = () => {
      const at = all.indexOf(OPEN);
      let upTo = at >= 0 ? at : all.length;
      if (at < 0)
        for (let n = Math.min(OPEN.length - 1, all.length); n > 0; n--)
          if (OPEN.startsWith(all.slice(-n))) {
            upTo = all.length - n;
            break;
          }
      if (upTo > shown) {
        a.onText(all.slice(shown, upTo));
        shown = upTo;
      }
    };
    const line = (text: string) => {
      let ev: any;
      try {
        ev = JSON.parse(text);
      } catch {
        return;
      }
      if (ev.type === "result") {
        result = ev;
        return;
      }
      const d = ev.type === "stream_event" && ev.event?.type === "content_block_delta" ? ev.event.delta : null;
      if (d?.type === "thinking_delta" && d.thinking) a.onThinking(d.thinking);
      if (d?.type === "text_delta" && d.text) {
        all += d.text;
        show();
      }
    };
    child.stdout.on("data", (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        line(buf.slice(0, i));
        buf = buf.slice(i + 1);
      }
    });
    child.stderr.on("data", (chunk) => {
      stderr = (stderr + chunk).slice(-2000);
    });
    child.on("error", (e) => finish(() => reject(e)));
    child.on("close", (code) =>
      finish(() => {
        if (buf.trim()) line(buf);
        if (!result)
          return reject(
            new Error(
              `Claude Code stopped without answering (${code}): ${stderr.trim().split("\n").pop() || "is it signed in? Run “claude” in a terminal once."}`.slice(
                0,
                600,
              ),
            ),
          );
        if (result.is_error)
          return reject(new Error(String(result.result || "Claude Code returned an error").slice(0, 600)));
        // (Nothing streamed: the answer as the result gives it.)
        if (!all && typeof result.result === "string") {
          all = result.result;
          show();
        }
        const toolCalls: Answer["toolCalls"] = [];
        for (const m of all.matchAll(/<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/g)) {
          try {
            const c = JSON.parse(m[1]);
            if (typeof c?.name === "string" && a.tools.some((t) => t.name === c.name))
              toolCalls.push({
                id: crypto.randomUUID().slice(0, 8),
                name: c.name,
                args: c.args && typeof c.args === "object" ? c.args : {},
              });
          } catch {
            /* not a call: left out */
          }
        }
        const at = all.indexOf(OPEN);
        resolve({ text: (at >= 0 ? all.slice(0, at) : all).trim(), toolCalls });
      }),
    );
    child.stdin.on("error", () => {});
    const content = [
      ...(last?.role === "user" ? last.images || [] : []).map((i) => ({
        type: "image",
        source: { type: "base64", media_type: i.type, data: i.data },
      })),
      { type: "text", text: transcript(rest) },
    ];
    child.stdin.end(`${JSON.stringify({ type: "user", message: { role: "user", content } })}\n`);
  });
}

// ---- The plan's limits -----------------------------------------------------------------------------------------------

export interface UsageLimit {
  name: string;
  /** Used, in percent. */ percent: number;
  resetsAt?: number;
  model?: string;
  near?: boolean;
}
export interface PlanUsage {
  /** "pro", "max", "team"…, "" when not said. */
  plan: string;
  limits: UsageLimit[];
  /** Paid usage beyond the plan, when it's turned on: money spent of the monthly cap. */
  extra?: { used: number; cap: number; currency: string; reached: boolean };
}

/** A reset time to the minute: the CLI's differ by microseconds from one answer to the next. */
const minute = (at: unknown) => {
  const ms = Date.parse(String(at || ""));
  return ms ? Math.round(ms / 60_000) * 60_000 : undefined;
};
const NAMES: Record<string, string> = {
  five_hour: "5-hour limit",
  seven_day: "weekly limit",
  seven_day_opus: "weekly Opus limit",
  seven_day_sonnet: "weekly Sonnet limit",
};

/** The CLI's answer in plain shape, or null when it has no plan limits (signed in with an API key, say). */
function readPlanUsage(answer: any): PlanUsage | null {
  const r = answer?.rate_limits;
  if (!r || answer.rate_limits_available === false) return null;
  const limits: UsageLimit[] = [];
  if (Array.isArray(r.limits) && r.limits.length) {
    for (const l of r.limits) {
      const percent = Number(l?.percent);
      if (!Number.isFinite(percent)) continue;
      const scope = String(l.scope?.model?.display_name || "");
      const name =
        l.kind === "session"
          ? "5-hour limit"
          : scope
            ? `weekly ${scope} limit`
            : l.group === "weekly"
              ? "weekly limit"
              : "plan limit";
      limits.push({
        name,
        percent,
        resetsAt: minute(l.resets_at),
        ...(scope ? { model: scope.toLowerCase() } : {}),
        ...(l.severity && l.severity !== "normal" ? { near: true } : {}),
      });
    }
  } else {
    for (const [key, name] of Object.entries(NAMES)) {
      const percent = r[key]?.utilization;
      if (typeof percent !== "number") continue;
      const model = /_(opus|sonnet)$/.exec(key)?.[1];
      limits.push({ name, percent, resetsAt: minute(r[key].resets_at), ...(model ? { model } : {}) });
    }
  }
  if (!limits.length) return null;
  const e = r.extra_usage,
    unit = 10 ** (Number(e?.decimal_places) || 0);
  const extra =
    e?.is_enabled && Number(e.monthly_limit) > 0
      ? {
          used: Number(e.used_credits) / unit || 0,
          cap: Number(e.monthly_limit) / unit,
          currency: String(e.currency || "USD"),
          reached: !!e.spend_limit_reached,
        }
      : undefined;
  return { plan: String(answer.subscription_type || ""), limits, ...(extra ? { extra } : {}) };
}

/** The warning for the chat's message box, from the plan's limits: the fullest one that counts for this model, once
 *  it's critical (80% used, or the service itself calls it close). */
export function planNotice(
  u: PlanUsage,
  model: string,
): { level: "warn" | "out"; text: string; resetsAt?: number; url?: string } | null {
  // "default" could be any model; a limit of another model doesn't concern "opus" or "sonnet".
  const mine = u.limits.filter((l) => !l.model || model === "default" || l.model.includes(model));
  const l = mine.filter((x) => x.near || x.percent >= 80).sort((a, b) => b.percent - a.percent)[0];
  if (!l) return null;
  const url = "https://claude.ai/settings/usage";
  if (l.percent < 100)
    return {
      level: "warn",
      text: `You've used ${Math.floor(l.percent)}% of your Claude ${l.name}`,
      resetsAt: l.resetsAt,
      url,
    };
  // Used up, but extra usage carries on where it's on and has money left.
  const x = u.extra && !u.extra.reached && u.extra.used < u.extra.cap ? u.extra : null;
  const money = (n: number) =>
    new Intl.NumberFormat("en", { style: "currency", currency: x?.currency || "USD" }).format(Math.max(0, n));
  return {
    level: x ? "warn" : "out",
    text: `You've reached your Claude ${l.name}${x ? `; now on extra usage (${money(x.used)} of ${money(x.cap)} spent)` : ""}`,
    resetsAt: l.resetsAt,
    url,
  };
}

/** Asks the CLI something about itself (a "control request", as the editor extensions do): it answers without calling
 *  a model, so it costs none of the limits. "get_usage": the plan's limits; "initialize": among other things its models. */
function control(subtype: string): Promise<any> {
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
const askUsage = async (): Promise<PlanUsage | null> => readPlanUsage(await control("get_usage"));

let lastUsage: { at: number; usage: Promise<PlanUsage | null> } | null = null;
/** The plan's limits now (asked at most once a minute); null when they can't be had. */
export function claudePlanUsage(): Promise<PlanUsage | null> {
  if (!lastUsage || Date.now() - lastUsage.at > 60_000) lastUsage = { at: Date.now(), usage: askUsage() };
  return lastUsage.usage;
}
/** An answer has just used some of the limits: asked again next time. */
function forgetPlanUsage() {
  lastUsage = null;
}
