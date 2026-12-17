// What the page is sent of a chat (shared/step-cut.ts): long outputs and commands of its code steps cut to their start
// and end, marked with their full lengths; the chat on disk stays whole, and GET /api/chats/<chat>/steps/<step> answers
// a step in full, behind the same check as the chat itself. Run: npx tsx --test tests/step-cut.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { CUT_MARK, CUT_OVER, HEAD, TAIL, chatForPage, cutStep, eventForPage, stepIn } from "../shared/step-cut";
import type { CodeStep } from "../shared/code";
import type { Chat } from "../shared/types";

const long = Array.from({ length: 400 }, (_, i) => `line ${i}`).join("\n");
const step = (over: Partial<CodeStep> = {}): CodeStep => ({
  type: "code",
  id: "s1",
  tool: "Bash",
  kind: "run",
  label: "Ran it",
  status: "done",
  command: "npm test",
  output: long,
  ...over,
});

test("cutting a step", () => {
  const s = step(),
    c = cutStep(s);
  assert.equal(c.output, long.slice(0, HEAD) + CUT_MARK + long.slice(-TAIL));
  assert.deepEqual(c.cut, { output: long.length });
  assert.equal(c.command, "npm test", "a short command stays");
  assert.equal(s.output, long, "the step itself isn't changed");
  assert.equal(s.cut, undefined);
  const short = step({ output: "x".repeat(CUT_OVER) });
  assert.equal(cutStep(short), short, "nothing to cut: the same step");
  const both = cutStep(step({ command: "y".repeat(5000) }));
  assert.deepEqual(both.cut, { output: long.length, command: 5000 });
  for (const status of ["running", "asking"] as const)
    assert.equal(cutStep(step({ status })).output, long, `a step that is ${status} stays whole`);
  assert.equal(cutStep(step({ kind: "agent", tool: "Task" })).output, long, "a helper's report stays whole");
  const ev = eventForPage({ type: "code", part: step() });
  assert.ok(ev.type === "code" && ev.part.cut?.output === long.length);
  const text = { type: "text" as const, delta: "hi" };
  assert.equal(eventForPage(text), text);
});

const chat = (): Chat => ({
  id: "chat-one",
  title: "T",
  createdAt: 1,
  updatedAt: 1,
  history: [{ role: "user", content: "secret history" }],
  messages: [
    { role: "user", text: "go", at: 1 },
    { role: "assistant", at: 2, parts: [{ type: "text", text: "ok" }, step()] },
  ],
});

test("a chat for the page", () => {
  const c = chat(),
    page = chatForPage(c);
  assert.equal("history" in page, false, "the model's history isn't sent");
  assert.equal(page.messages[0], c.messages[0], "a message without steps is the same");
  const s = page.messages[1].parts![1] as CodeStep;
  assert.equal(s.cut?.output, long.length);
  assert.equal((c.messages[1].parts![1] as CodeStep).output, long, "the chat itself stays whole");
  assert.equal(stepIn(c, "s1")?.output, long);
  assert.equal(stepIn(c, "nope"), undefined);
});

test("the routes: the chat cut, a step whole, the same check", async () => {
  process.env.PORTAL_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "step-cut-"));
  const { writeChat, readChat } = await import("../server/store");
  const { makeServer } = await import("../server/http/server");
  writeChat(chat());
  const server = makeServer(false);
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const port = (server.address() as { port: number }).port;
  const get = (p: string, headers: Record<string, string> = {}) =>
    new Promise<{ status: number; body: any }>((done, fail) =>
      http
        .get({ host: "127.0.0.1", port, path: p, headers }, (r) => {
          let s = "";
          r.on("data", (c) => (s += c));
          r.on("end", () => done({ status: r.statusCode!, body: JSON.parse(s) }));
        })
        .on("error", fail),
    );
  try {
    const one = await get("/api/chats/chat-one");
    assert.equal(one.status, 200);
    assert.equal(one.body.history, undefined);
    assert.equal(one.body.messages[1].parts[1].cut.output, long.length);
    const full = await get("/api/chats/chat-one/steps/s1");
    assert.deepEqual(full.body, { output: long, command: "npm test" });
    assert.equal((await get("/api/chats/chat-one/steps/nope")).status, 404);
    assert.equal((await get("/api/chats/chat-two/steps/s1")).status, 404);
    // Another site's page gets neither, as with the chat itself.
    const evil = { origin: "https://evil.example" };
    assert.equal((await get("/api/chats/chat-one", evil)).status, 403);
    assert.equal((await get("/api/chats/chat-one/steps/s1", evil)).status, 403);
    assert.equal((readChat("chat-one")!.messages[1].parts![1] as CodeStep).output, long, "the file stays whole");
  } finally {
    server.close();
    fs.rmSync(process.env.PORTAL_DATA!, { recursive: true, force: true });
  }
});
