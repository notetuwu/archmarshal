// Stand-ins for a model server on another computer, for the tests: a fake Ollama (/api/tags, /api/ps, /api/chat) and
// a fake OpenAI-compatible server (/v1/models, /v1/chat/completions), bound to this computer's address on the network
// (not 127.0.0.1), on free ports. `delay` makes one slow to answer, as a Raspberry Pi loading a model is. They answer
// any chat with a fixed sentence.
import http from "node:http";
import os from "node:os";
import type { AddressInfo } from "node:net";

/** This computer's first private IPv4 address on the network (192.168…, 10…, 172.16–31…), or null. */
export function lanAddress(): string | null {
  for (const list of Object.values(os.networkInterfaces()))
    for (const a of list || []) {
      if (a.family === "IPv4" && !a.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address))
        return a.address;
    }
  return null;
}

export interface Fake {
  url: string;
  close: () => Promise<void>;
  chats: number;
}
export const SAID = "Hello from the other computer.";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function read(req: http.IncomingMessage): Promise<any> {
  let s = "";
  for await (const c of req) s += c;
  try {
    return JSON.parse(s || "{}");
  } catch {
    return {};
  }
}

function start(
  host: string,
  handle: (req: http.IncomingMessage, res: http.ServerResponse, f: Fake) => Promise<void>,
): Promise<Fake> {
  return new Promise((resolve) => {
    const f: Fake = { url: "", chats: 0, close: async () => {} };
    const sockets = new Set<import("node:net").Socket>();
    const srv = http.createServer((req, res) => {
      handle(req, res, f).catch(() => {
        try {
          res.writeHead(500);
          res.end();
        } catch {
          /* gone */
        }
      });
    });
    srv.on("connection", (s) => {
      sockets.add(s);
      s.on("close", () => sockets.delete(s));
    });
    srv.listen(0, host, () => {
      f.url = `http://${host}:${(srv.address() as AddressInfo).port}`;
      f.close = () =>
        new Promise((r) => {
          for (const s of sockets) s.destroy();
          srv.close(() => r());
        });
      resolve(f);
    });
  });
}

/** A fake Ollama with two models, one of them loaded. `delay`: ms before any answer. `key`: the key it wants. */
export function fakeOllama(host: string, o: { delay?: number; key?: string } = {}): Promise<Fake> {
  return start(host, async (req, res, f) => {
    if (o.delay) await sleep(o.delay);
    if (o.key && req.headers.authorization !== `Bearer ${o.key}`) {
      res.writeHead(401);
      return void res.end("unauthorized");
    }
    const json = (b: unknown) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(b));
    };
    if (req.url === "/api/tags")
      return json({
        models: [
          {
            name: "qwen3:1.7b",
            size: 1_400_000_000,
            details: { parameter_size: "1.7B" },
            capabilities: ["completion", "tools"],
          },
          { name: "gemma3:1b", size: 815_000_000, details: { parameter_size: "1B" } },
        ],
      });
    if (req.url === "/api/ps") return json({ models: [{ name: "qwen3:1.7b" }] });
    if (req.url === "/api/version") return json({ version: "0.0.0-fake" });
    if (req.url === "/api/chat" && req.method === "POST") {
      const body = await read(req);
      f.chats++;
      res.writeHead(200, { "Content-Type": "application/x-ndjson" });
      for (const w of SAID.split(" "))
        res.write(
          JSON.stringify({ model: body.model, message: { role: "assistant", content: `${w} ` }, done: false }) + "\n",
        );
      return void res.end(
        JSON.stringify({
          model: body.model,
          message: { role: "assistant", content: "" },
          done: true,
          done_reason: "stop",
        }) + "\n",
      );
    }
    // (Ollama answers the OpenAI API too.)
    if (req.url === "/v1/models") return json({ data: [{ id: "qwen3:1.7b" }, { id: "gemma3:1b" }] });
    res.writeHead(404);
    res.end("404 page not found");
  });
}

/** A fake OpenAI-compatible server (llama.cpp's llama-server) serving one model. `delay`: ms before any answer;
 *  `firstWord`: ms before the first word of a chat (a model loading). */
export function fakeOpenAi(host: string, o: { delay?: number; firstWord?: number; key?: string } = {}): Promise<Fake> {
  return start(host, async (req, res, f) => {
    if (o.delay) await sleep(o.delay);
    if (o.key && req.headers.authorization !== `Bearer ${o.key}`) {
      res.writeHead(401);
      return void res.end(JSON.stringify({ error: { message: "Invalid API Key" } }));
    }
    const json = (b: unknown) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(b));
    };
    if (req.url === "/v1/models")
      return json({ object: "list", data: [{ id: "llama-3.2-3b-instruct", object: "model" }] });
    if (req.url === "/v1/chat/completions" && req.method === "POST") {
      const body = await read(req);
      f.chats++;
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      if (o.firstWord) await sleep(o.firstWord);
      for (const w of SAID.split(" "))
        res.write(
          `data: ${JSON.stringify({ model: body.model, choices: [{ index: 0, delta: { content: `${w} ` } }] })}\n\n`,
        );
      res.write("data: [DONE]\n\n");
      return void res.end();
    }
    res.writeHead(404);
    res.end(JSON.stringify({ error: { message: "Not found" } }));
  });
}
