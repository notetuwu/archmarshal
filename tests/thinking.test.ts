// How much a model thinks, as it reaches the model's server (server/ai.ts, server/code/harness.ts), and deep research in
// a code chat (server/code/mcp.ts, server/research.ts): its notes go to the chat's model, once. With stand-ins for the
// models, the search and the web. Run: npx tsx --test tests/thinking.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

const data = fs.mkdtempSync(path.join(os.tmpdir(), "thinking-"));
process.env.PORTAL_DATA = data;
// (Strata's own commands act on whatever model runs on this computer, the person's too: with no Strata here there are none.)
process.env.STRATA_DATA_DIR = path.join(data, "no-strata");
fs.mkdirSync(path.join(data, "searxng"));
fs.writeFileSync(path.join(data, "searxng.json"), JSON.stringify({ port: 47999 }));
const asked: any[] = [],
  searched: string[] = [],
  real = globalThis.fetch;
let say: (b: any) => string = () => "Hello.";
const srv = http.createServer((req, res) => {
  let b = "";
  req.on("data", (d) => (b += d));
  req.on("end", () => {
    if (req.url === "/metrics")
      return void res.end(JSON.stringify({ live: { state: "idle", queued: 0 }, requests: [] }));
    if (!/chat/.test(req.url!)) return void res.end(JSON.stringify({ data: [{ id: "fake" }], models: [] }));
    const body = JSON.parse(b);
    asked.push(body);
    if (req.url === "/api/chat") return void res.end(`${JSON.stringify({ message: { content: "Hi" }, done: true })}\n`);
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: say(body) } }] })}\n\ndata: [DONE]\n\n`);
  });
});
await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
// (Nothing leaves this computer: the search and the one "page" are answered here.)
globalThis.fetch = (async (u: any, o: any) => {
  const at = String(u?.url || u);
  if (at.startsWith("http://127.0.0.1:47999")) {
    const q = new URL(at).searchParams.get("q");
    if (q) searched.push(q);
    return new Response(
      JSON.stringify({ results: q ? [{ url: "http://93.184.216.34/zustand", title: "Zustand 5", content: "x" }] : [] }),
      { headers: { "Content-Type": "application/json" } },
    );
  }
  if (at.startsWith("http://93.184.216.34"))
    return new Response(
      `<html><head><title>Zustand 5</title></head><body><article>${"<p>Zustand 5 drops React 17 and needs React 18 or newer, says its release page.</p>".repeat(20)}</article></body></html>`,
      { headers: { "Content-Type": "text/html" } },
    );
  if (!at.startsWith("http://127.0.0.1")) throw new Error(`not in a test: ${at}`);
  return real(u, o);
}) as typeof fetch;

const store = await import("../server/store"),
  { askModel, findModel } = await import("../server/ai"),
  { runTurn } = await import("../server/chat");
store.writeSettings({ ai: { strataUrl: url, ollamaUrl: url, findLocal: false }, apps: [] });
const ask = (id: string, more: object = {}) =>
  askModel({
    ...findModel(id)!,
    messages: [{ role: "user", content: "hi" }],
    tools: [],
    signal: new AbortController().signal,
    onText: () => {},
    onThinking: () => {},
    ...more,
  });

test("each level reaches Strata, and Ollama thinks or doesn't", async () => {
  for (const [level, effort] of [
    ["low", "low"],
    ["high", "high"],
    ["xhigh", "xhigh"],
  ]) {
    store.writeSettings({ ai: { strataEffort: level } });
    await ask("strata::fake");
    assert.equal(asked.at(-1).reasoning_effort, effort);
    assert.equal(asked.at(-1).chat_template_kwargs, undefined);
  }
  await ask("strata::fake", { noThink: true });
  assert.deepEqual(asked.at(-1).chat_template_kwargs, { enable_thinking: false });
  assert.equal(asked.at(-1).reasoning_effort, undefined);
  // (Strata "serves" nothing while Ollama is asked: only one model is loaded at a time.)
  const ollama = async () => {
    store.writeSettings({ ai: { strataUrl: "http://127.0.0.1:9" } });
    await ask("ollama::m");
    store.writeSettings({ ai: { strataUrl: url } });
  };
  await ollama();
  assert.equal(asked.at(-1).think, undefined);
  store.writeSettings({ ai: { strataEffort: "off" } });
  await ask("strata::fake");
  assert.deepEqual(asked.at(-1).chat_template_kwargs, { enable_thinking: false });
  await ollama();
  assert.equal(asked.at(-1).think, false);
});

test("a conversation has its own switch", async () => {
  const chat = store.newChat();
  store.writeChat(chat);
  const turn = (think: boolean) =>
    runTurn(
      {
        chatId: chat.id,
        text: "hi",
        images: [],
        model: "strata::fake",
        tools: false,
        talk: { work: "strata::fake", think, just: true },
      },
      () => {},
      new AbortController().signal,
    );
  store.writeSettings({ ai: { strataEffort: "off" } });
  await turn(true);
  assert.equal(asked.at(-1).reasoning_effort, "low");
  store.writeSettings({ ai: { strataEffort: "high" } });
  await turn(true);
  assert.equal(asked.at(-1).reasoning_effort, "high");
  await turn(false);
  assert.deepEqual(asked.at(-1).chat_template_kwargs, { enable_thinking: false });
});

test("apps and code chats know the level", async () => {
  const { modelsForApp } = await import("../server/local");
  store.writeSettings({ ai: { strataEffort: "xhigh", codeEffort: "off" } });
  const m = await modelsForApp();
  assert.equal(m.thinking, "most");
  assert.equal(m.models.find((x) => x.providerId === "strata")?.thinking, "levels");
  assert.equal(store.readSettings().ai.codeEffort, "low", "a code chat always thinks a little");
});

test("deep research in a code chat", async () => {
  const { mcpFor, handleMcp } = await import("../server/code/mcp"),
    { ports } = await import("../server/share"),
    { runResearch } = await import("../server/research");
  const line = http.createServer((req, res) => void handleMcp(req, res, req.url!));
  await new Promise<void>((r) => line.listen(0, "127.0.0.1", r));
  ports.api = (line.address() as AddressInfo).port;
  const chat = store.newChat();
  store.writeChat(chat);
  const call = async (u: string, method: string, params: object = {}) => {
    const t = await (
      await real(u, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      })
    ).text();
    return JSON.parse(t.includes("data: ") ? t.split("data: ")[1] : t).result;
  };
  try {
    const plain = mcpFor(chat.id)!;
    assert.ok(
      !(await call(plain.url, "tools/list")).tools.some((t: any) => t.name === "deep_research"),
      "only when it's switched on",
    );
    plain.done();
    say = (b) => {
      const s = b.messages[0].content;
      return /plan web research/.test(s)
        ? '{"queries": ["zustand 5 react 18"]}'
        : /take notes/.test(s)
          ? "Zustand 5 needs React 18 or newer, according to its release page."
          : '{"queries": []}';
    };
    const parts: any[] = [],
      seen: any[] = [],
      found = findModel("strata::fake")!;
    const mcp = mcpFor(chat.id, (question, project) =>
      runResearch({
        chat,
        question,
        project,
        found,
        signal: new AbortController().signal,
        send: (e) => seen.push(e),
        save: () => {},
        parts,
        grow: () => assert.fail("the chat's model writes the answer"),
      }),
    )!;
    assert.ok((await call(mcp.url, "tools/list")).tools.some((t: any) => t.name === "deep_research"));
    asked.length = 0;
    const got = await call(mcp.url, "tools/call", {
      name: "deep_research",
      arguments: { question: "Can we move to Zustand 5?", context: "A React 17 app called Moonbase." },
    });
    assert.match(got.content[0].text, /\[1\] Zustand 5[\s\S]*needs React 18/);
    assert.match(asked[0].messages[1].content, /React 17 app/);
    assert.match(asked[0].messages[0].content, /Never put the project's own name/);
    assert.deepEqual(
      searched.filter((q) => q !== "test"),
      ["zustand 5 react 18"],
    ); // ("test": asking whether the search answers at all.)
    assert.equal(parts[0].status, "done");
    assert.equal(parts[0].sources.length, 1);
    assert.equal(store.readChat(chat.id)!.history.length, 0);
    assert.equal(
      (await call(mcp.url, "tools/call", { name: "deep_research", arguments: { question: "again", context: "" } }))
        .isError,
      true,
      "once a message",
    );
    mcp.done();
  } finally {
    line.close();
    line.closeAllConnections();
    srv.close();
    srv.closeAllConnections();
    fs.rmSync(data, { recursive: true, force: true });
  }
  setTimeout(() => process.exit(), 200).unref();
});
