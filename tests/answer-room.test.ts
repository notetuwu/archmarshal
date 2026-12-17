// How long one answer of a local model in code mode may be: a file is written in one answer, and one cut off at the
// limit isn't written at all. Run: npx tsx tests/answer-room.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "am-room-"));
process.env.PORTAL_DATA = dir;
process.env.STRATA_DATA_DIR = path.join(dir, "strata");
const { answerRoom, answerRoomOf, pointAt } = await import("../server/code/harness/models");
const { systemFor } = await import("../server/code/harness/prompts");
const { newChat, writeSettings } = await import("../server/store");

assert.deepEqual(
  [4096, 16_384, 32_768, 65_536, 131_072, 524_288].map(answerRoom),
  [8192, 8192, 8192, 16_384, 32_000, 32_000],
);

writeSettings({ ai: { strataCtx: 524_288, numCtx: 16_384 } });
const of = (id: string, kind: "openai" | "ollama" | "claude") =>
  ({ id, kind, name: id, baseUrl: "http://127.0.0.1:9", local: true, place: "here" }) as any;
const strata = of("strata", "openai"),
  ollama = of("ollama", "ollama");
assert.equal(pointAt({ provider: strata, model: "m" }).env.CLAUDE_CODE_MAX_OUTPUT_TOKENS, "32000");
assert.equal(pointAt({ provider: ollama, model: "m" }).env.CLAUDE_CODE_MAX_OUTPUT_TOKENS, "8192");
assert.equal(answerRoomOf(of("claude", "claude")), undefined);

// Told to write long files in parts only where the room is small.
const scope = { folder: dir, extras: [], hide: [], roots: [dir] };
const told = (p: any) =>
  /in parts: the first part with Write/.test(systemFor(newChat(), "edits", true, true, scope, answerRoomOf(p)));
assert.deepEqual([told(ollama), told(strata)], [true, false]);

fs.rmSync(dir, { recursive: true, force: true });
console.log("answer-room: ok");
process.exit(0);
