// Which models can drive the harness, how it's pointed at one (its environment and arguments), whether a local
// model server answers first, and its errors in plain words.
import fs from "node:fs";
import path from "node:path";
import type { Provider } from "../../../shared/types";
import { findClaude } from "../../claude";
import { roomFor } from "../../local";
import { DATA, readSettings } from "../../store";
import { strataReady } from "../../strata";
import { type CodeRun, short } from "./common";

export type How = "plan" | "strata" | "ollama" | "anthropic" | "openrouter";
export const howOf = (p: Provider): How | null =>
  p.kind === "claude"
    ? "plan"
    : p.id === "strata"
      ? "strata"
      : p.kind === "ollama"
        ? "ollama"
        : p.cloud === "anthropic" && p.apiKey
          ? "anthropic"
          : p.cloud === "openrouter" && p.apiKey
            ? "openrouter"
            : null;

/** Whether this model can drive the harness (and so whether Code is offered with it). */
export function canCode(provider: Provider): boolean {
  return !!howOf(provider) && !!findClaude();
}

/** The harness's own folder for everything that isn't the person's plan: no login, no settings, no memory of theirs. */
const CONFIG = path.join(DATA, "code", "claude-config");

/** How many tokens one answer of a local model may have, its thinking included, by the context it has. A file is written
 *  in one answer: cut off in the middle it isn't written at all, and the model is only told its JSON is broken. (At 8192
 *  for every context, 20 of 23 such failures seen until 2026-12-17 were answers cut off there.) */
export const answerRoom = (context: number) => Math.min(32_000, Math.max(8192, Math.floor(context / 4)));
/** The same for a model that drives the harness; undefined: one that isn't local, which has its own limit. */
export function answerRoomOf(provider: Provider): number | undefined {
  const how = howOf(provider),
    ai = readSettings().ai;
  return how === "strata" ? answerRoom(ai.strataCtx) : how === "ollama" ? answerRoom(ai.numCtx) : undefined;
}

/** The environment and the arguments that point the harness at this model. */
export function pointAt(found: CodeRun["found"]): { env: NodeJS.ProcessEnv; args: string[] } {
  const how = howOf(found.provider)!,
    ai = readSettings().ai,
    env: NodeJS.ProcessEnv = { ...process.env };
  // (Dev servers the model starts must not open a window on the person's screen: Vite, webpack and the like read
  // BROWSER, and "none" means open nothing — the page is looked at with the browser tools instead.)
  env.BROWSER = "none";
  if (how === "plan") {
    // The plan's login, never a key or another server from the environment.
    for (const k of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "ANTHROPIC_MODEL"])
      delete env[k];
    return { env, args: found.model && found.model !== "default" ? ["--model", found.model] : [] };
  }
  // Nothing inherited that says where to ask or how (a key, a cloud to use, limits); where Git Bash is stays.
  for (const k of Object.keys(env))
    if (/^(ANTHROPIC_|CLAUDE_CODE_|CLAUDECODE$|CLAUDE_CONFIG_DIR$)/i.test(k) && !/GIT_BASH/i.test(k)) delete env[k];
  fs.mkdirSync(CONFIG, { recursive: true });
  Object.assign(env, {
    CLAUDE_CONFIG_DIR: CONFIG,
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    DISABLE_AUTOUPDATER: "1",
    DISABLE_TELEMETRY: "1",
  });
  // (The harness asks for "its" small and big models by these names: all are the one model.)
  const names = {
    ANTHROPIC_MODEL: found.model,
    ANTHROPIC_SMALL_FAST_MODEL: found.model,
    ANTHROPIC_DEFAULT_SONNET_MODEL: found.model,
    ANTHROPIC_DEFAULT_OPUS_MODEL: found.model,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: found.model,
  };
  if (how === "anthropic") {
    env.ANTHROPIC_API_KEY = found.provider.apiKey;
    return { env, args: ["--model", found.model] };
  }
  if (how === "openrouter")
    Object.assign(env, names, {
      ANTHROPIC_BASE_URL: "https://openrouter.ai/api",
      ANTHROPIC_AUTH_TOKEN: found.provider.apiKey,
      ANTHROPIC_API_KEY: "",
    });
  // (A model on this computer goes without the harness's own memory of the folder: its instructions are about 600
  // tokens of every request, read again and again by a model that is slow to read, and it rarely wrote one. Measured
  // on 2026-12-12, code/circles. The tools it never used were left in: taking them out saved only 200 more.)
  if (how === "strata" || how === "ollama") env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = "1";
  if (how === "strata")
    Object.assign(env, names, {
      ANTHROPIC_BASE_URL: ai.strataUrl,
      ANTHROPIC_AUTH_TOKEN: "strata-local",
      CLAUDE_CODE_MAX_CONTEXT_TOKENS: String(ai.strataCtx),
      CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(answerRoom(ai.strataCtx)),
      // (It names a level in every request, "high" unless told otherwise, and that wins over the one Strata was started with.)
      CLAUDE_CODE_EFFORT_LEVEL: ai.codeEffort === "xhigh" ? "max" : ai.codeEffort === "off" ? "low" : ai.codeEffort,
    });
  // (Any Ollama: this computer's, or one on another computer of the person's, which speaks the same Anthropic API.)
  if (how === "ollama")
    Object.assign(env, names, {
      ANTHROPIC_BASE_URL: found.provider.baseUrl,
      ANTHROPIC_AUTH_TOKEN: found.provider.apiKey || "ollama",
      CLAUDE_CODE_MAX_CONTEXT_TOKENS: String(ai.numCtx),
      CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(answerRoom(ai.numCtx)),
    });
  return { env, args: [] };
}

/** A local model server is asked first whether it's there (the harness itself would try for minutes before saying). */
export async function reach(found: CodeRun["found"], signal?: AbortSignal) {
  const how = howOf(found.provider),
    ai = readSettings().ai;
  if (how === "strata") {
    // (Stopped, or serving another model: started with this one first, as a chat's answer would be. The page shows that.)
    await strataReady(found.model, signal).catch((e) => {
      if (signal?.aborted) throw e;
    });
    const ok = await fetch(`${ai.strataUrl}/v1/models`, { signal: AbortSignal.timeout(4000) }).then(
      (r) => r.ok,
      () => false,
    );
    if (!ok)
      throw new Error(
        `Strata isn't answering at ${ai.strataUrl}. Start it (Settings → Local models), then send this again.`,
      );
  }
  if (how === "ollama") {
    await roomFor(found.provider, found.model);
    // (Nothing is loaded by this: without a model named it only says so, in Anthropic's words if it speaks them.)
    const at = found.provider.baseUrl,
      far = found.provider.place === "network";
    const status = await fetch(`${at}/v1/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      signal: AbortSignal.timeout(far ? 10000 : 4000),
    }).then(
      (r) => r.status,
      () => 0,
    );
    if (!status)
      throw new Error(
        far
          ? `${found.provider.name} isn't answering at ${at}. Check that the computer is on and Ollama runs there, then send this again.`
          : `Ollama isn't answering at ${at}. Start it, then send this again.`,
      );
    if (status === 404 || status === 405)
      throw new Error(
        "This Ollama is too old for code mode: it doesn't speak the Anthropic API yet (/v1/messages). Update Ollama, then send this again.",
      );
  }
}
/** An error of the harness in plain words. */
export function plainError(msg: string, found: CodeRun["found"]): string {
  const how = howOf(found.provider),
    where = how === "plan" ? "Claude" : found.provider.name;
  if (/ECONNREFUSED|Connection error|fetch failed|ENOTFOUND|ETIMEDOUT/i.test(msg))
    return `${where} isn't answering${found.provider.local ? " (is it still running?)" : found.provider.place === "network" ? " (is that computer on?)" : " (is the internet there?)"}: ${short(msg, 200)}`;
  if (/\b401\b|authentication|invalid.*api.?key|\/login/i.test(msg))
    return how === "plan"
      ? "Claude Code isn't signed in. Run “claude” in a terminal once and sign in."
      : `${where} refused the key: ${short(msg, 200)}`;
  return msg.slice(0, 600);
}
