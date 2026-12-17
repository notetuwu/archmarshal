// Looking at the person's screen (server/own/screen.ts): when it's asked, and how the picture reaches the model (the
// next message), with a stand-in for the camera and for the model. Run: npx tsx --test tests/own-screen.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

test("the picture of the screen", async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "own-screen-"));
  process.env.PORTAL_DATA = data;
  // (Strata's own commands act on whatever model runs on this computer, the person's too: with no Strata here there are none.)
  process.env.STRATA_DATA_DIR = path.join(data, "no-strata");
  const asked: any[] = [];
  let blind = false;
  const srv = http.createServer((req, res) => {
    let b = "";
    req.on("data", (d) => (b += d));
    req.on("end", () => {
      if (!req.url!.endsWith("/chat/completions"))
        return void res
          .writeHead(200, { "Content-Type": "application/json" })
          .end(JSON.stringify({ data: [{ id: "fake" }] }));
      const body = JSON.parse(b);
      asked.push(body);
      const last = body.messages.at(-1),
        pic = Array.isArray(last.content);
      if (pic && blind)
        return void res
          .writeHead(400, { "Content-Type": "application/json" })
          .end(JSON.stringify({ error: { message: "image input is not supported" } }));
      const look =
        last.role === "user" && !pic && /look/.test(String(last.content)) && !/picture/i.test(String(last.content));
      const delta = look
        ? {
            tool_calls: [
              {
                index: 0,
                id: `c${asked.length}`,
                type: "function",
                function: { name: "screen_look", arguments: "{}" },
              },
            ],
          }
        : { content: pic ? "I see it" : "I can't see it" };
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.end(
        `data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: look ? "tool_calls" : "stop" }] })}\n\ndata: [DONE]\n\n`,
      );
    });
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  try {
    const { callOwn } = await import("../server/own/tools");
    const { camera } = await import("../server/own/screen");
    const store = await import("../server/store"),
      { runTurn } = await import("../server/chat");
    let n = 0;

    camera.ready = () => true;
    camera.pointer = async () => null;
    camera.take = async () => ({
      pictures: [{ type: "image/jpeg", data: `PIC${++n}` }],
      screen: 1,
      screens: 1,
      width: 10,
      height: 10,
      pointed: false,
    });

    // When it's asked.
    const asks = async (allow: "ask" | "edits" | "all", local: boolean, kind: "chat" | "talk" = "chat") => {
      let was = false;
      const r = await callOwn(
        "screen_look",
        {},
        { chatId: "x", kind, byPerson: true, allow, model: { id: "none", local } },
        async () => {
          was = true;
          return false;
        },
      );
      return was || /^Not done yet/.test(r.text);
    };
    assert.equal(await asks("ask", true), true, "Ask: asked");
    assert.equal(await asks("edits", true), false, "Auto, a model here: not asked");
    assert.equal(await asks("edits", false), true, "Auto, a model elsewhere: asked");
    assert.equal(await asks("all", false), false, "Bypass: not asked");
    assert.equal(await asks("all", false, "talk"), true, "by voice, a model elsewhere: asked");

    // How it reaches the model.
    const s = store.readSettings();
    s.ai.strataUrl = url;
    store.writeSettings(s);
    const chat = store.newChat();
    store.writeChat(chat);
    const turn = (text: string) =>
      runTurn(
        { chatId: chat.id, text, images: [], model: "strata::fake", tools: true, allow: "edits" },
        () => {},
        new AbortController().signal,
      );
    const pics = () => store.readChat(chat.id)!.history.flatMap((m) => (m.images || []).map((i) => i.data));
    n = 0;
    await turn("look");
    const sent = asked.at(-1).messages;
    assert.equal(sent.at(-2).role, "tool");
    assert.match(sent.at(-1).content[1].image_url.url, /base64,PIC1$/);
    await turn("look");
    assert.deepEqual(pics(), ["PIC1", "PIC2"], "a few are kept, so what the model has read stays as it was");
    assert.equal(
      asked.at(-1).messages[0].content,
      asked[0].messages[0].content,
      "the instructions stay the same from turn to turn",
    );
    assert.equal(
      store
        .readChat(chat.id)!
        .messages.flatMap((m) => m.parts || [])
        .filter((p) => p.type === "tool" && p.shots).length,
      2,
      "the chat shows both",
    );
    for (let i = 0; i < 5; i++) await turn("look");
    assert.deepEqual(pics(), ["PIC7"], "the old ones go together");
    await turn("look");
    blind = true;
    await turn("look");
    assert.deepEqual(pics(), [], "a model that can't see it: taken out");
    await turn("hello");
    assert.match(JSON.stringify(store.readChat(chat.id)!.messages.at(-1)), /can't see it/, "and the chat goes on");
  } finally {
    srv.close();
    srv.closeAllConnections();
    fs.rmSync(data, { recursive: true, force: true });
  }
  setTimeout(() => process.exit(), 200).unref();
});
