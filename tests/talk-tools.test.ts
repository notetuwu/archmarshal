// The conversation's tools (server/talk.ts, tuck; server/chat.ts): the ones it rarely needs are only named, can be
// looked up and called all the same, and nothing is given with the Agent switch off; the instructions stay the same from
// turn to turn. With a stand-in for the model. Run: npx tsx --test tests/talk-tools.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

test("the conversation's tools", async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "talk-tools-"));
  process.env.PORTAL_DATA = data;
  // (Strata's own commands act on whatever model runs on this computer, the person's too: with no Strata here there are none.)
  process.env.STRATA_DATA_DIR = path.join(data, "no-strata");
  const asked: any[] = [];
  let calls: { name: string; args: unknown }[] = [],
    request = 0;
  const srv = http.createServer((req, res) => {
    let b = "";
    req.on("data", (d) => (b += d));
    req.on("end", () => {
      const say = (o: unknown) => res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(o));
      if (req.url === "/metrics")
        return void say({ live: { state: "idle", queued: 0 }, requests: [{ id: `r${request}` }] });
      if (!req.url!.endsWith("/chat/completions")) return void say({ data: [{ id: "fake" }] });
      asked.push(JSON.parse(b));
      request++;
      const call = calls.shift();
      const delta = call
        ? {
            tool_calls: [
              {
                index: 0,
                id: `c${request}`,
                type: "function",
                function: { name: call.name, arguments: JSON.stringify(call.args) },
              },
            ],
          }
        : { content: "Done." };
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.end(
        `data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: call ? "tool_calls" : "stop" }] })}\n\ndata: [DONE]\n\n`,
      );
    });
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  try {
    const store = await import("../server/store"),
      { contextUse, readAhead, runTurn } = await import("../server/chat"),
      { ownTools } = await import("../server/own/tools");
    const s = store.readSettings();
    s.ai.strataUrl = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    s.apps = [];
    store.writeSettings(s);
    const chat = store.newChat();
    store.writeChat(chat);
    const model = "strata::fake",
      talk = { work: model, most: 16000 };
    const turn = (text: string, page: any = { kind: "mail" }, more: object = {}) =>
      runTurn(
        {
          chatId: chat.id,
          text,
          images: [],
          model,
          tools: true,
          talk: { ...talk, ...more },
          screen: { front: "", views: {}, where: page },
        },
        () => {},
        new AbortController().signal,
      );

    await turn("hi");
    const names = asked[0].tools.map((t: any) => t.function.name),
      list = asked[0].tools.find((t: any) => t.function.name === "tools_show").function.description;
    assert.ok(
      names.includes("go_to") &&
        names.includes("screen_look") &&
        names.includes("tasks_start") &&
        !names.includes("git_status"),
    );
    for (const t of ownTools("talk"))
      assert.ok(names.includes(t.name) || list.includes(`- ${t.name}:`), `${t.name} is neither given nor in the list`);

    calls = [
      { name: "tools_show", args: { tools: ["skills_list"] } },
      { name: "tools_use", args: { tool: "skills_list", args: {} } },
    ];
    await turn("which skills are there?");
    const parts = store
      .readChat(chat.id)!
      .messages.at(-1)!
      .parts!.filter((p) => p.type === "tool") as any[];
    assert.deepEqual(
      parts.map((p) => [p.name, p.status]),
      [
        ["tools_show", "done"],
        ["skills_list", "done"],
      ],
      "shown as the tool it is",
    );
    assert.match(JSON.stringify(asked.at(-2).messages.at(-1)), /Arguments \(JSON Schema\)/);

    // Another page: said with the message; what came before stays word for word.
    await turn("and now?", { kind: "app", id: "x", name: "Finance" });
    const last = asked.at(-1).messages;
    assert.equal(last[0].content, asked[0].messages[0].content);
    assert.deepEqual(asked.at(-1).tools, asked[0].tools);
    assert.match(last.at(-1).content, /and now\?[\s\S]*Finance/);
    assert.equal(last[1].content, asked[0].messages[1].content);

    // Read ahead: not when it's read already; again once something else was asked; ending with the last answer.
    const ahead = (tools = true) => readAhead({ chatId: chat.id, model, tools, talk });
    assert.equal((await ahead()).did, "");
    request++;
    assert.equal((await ahead()).did, "read");
    assert.equal(asked.at(-1).messages.at(-1).role, "assistant");
    assert.equal(asked.at(-1).max_tokens, 1);
    assert.deepEqual(asked.at(-1).messages.slice(0, 2), last.slice(0, 2));
    assert.equal((await ahead()).did, "");

    // Agent off: only talking.
    assert.equal((await ahead(false)).did, "read", "other instructions: read anew");
    await turn("just chat", undefined, { just: true });
    assert.ok(!asked.at(-1).tools?.length);
    assert.ok(asked.at(-1).messages[0].content.length < 2500);

    // What a picture counts for, and the tools in Ollama's window.
    const pic = {
      ...store.newChat(),
      history: [{ role: "user" as const, content: "", images: [{ type: "image/jpeg", data: "x" }] }],
    };
    assert.equal(contextUse(pic, { id: "strata", kind: "openai" } as any).used, 450);
    assert.equal(contextUse(pic, { id: "ollama", kind: "ollama" } as any, Infinity, 1e6).budget, 2000);
  } finally {
    srv.close();
    srv.closeAllConnections();
    fs.rmSync(data, { recursive: true, force: true });
  }
  setTimeout(() => process.exit(), 200).unref();
});
