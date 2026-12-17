// The line: /mcp/<token> answers the harness's JSON-RPC messages (initialize, ping, tools/list, tools/call), a tool
// call as a stream kept open while it works.
import type http from "node:http";
import { readChat } from "../../store";
import { ownGuide } from "../../own/tools";
import { call } from "./call";
import { Refused } from "./common";
import { tokens } from "./tokens";
import { RESEARCH_TOOL, toolsOf } from "./tools";

export const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

export function readBody(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > 4e6) {
        reject(new Error("Too big"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "null"));
      } catch {
        reject(new Error("Not JSON"));
      }
    });
    req.on("error", reject);
  });
}

/** /mcp/<token>. False: not one of them. */
export async function handleMcp(req: http.IncomingMessage, res: http.ServerResponse, p: string): Promise<boolean> {
  const t = tokens.get(p.slice("/mcp/".length).split("/")[0]);
  if (!t) return false;
  const json = (status: number, b?: unknown) => {
    res
      .writeHead(status, b === undefined ? {} : { "Content-Type": "application/json" })
      .end(b === undefined ? undefined : JSON.stringify(b));
  };
  // (No stream of the server's own, and no session to end.)
  if (req.method === "GET") {
    res.writeHead(405, { Allow: "POST" }).end();
    return true;
  }
  if (req.method === "DELETE") {
    json(200, {});
    return true;
  }
  if (req.method !== "POST") {
    res.writeHead(405, { Allow: "POST" }).end();
    return true;
  }
  let msg: any;
  try {
    msg = await readBody(req);
  } catch {
    json(400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
    return true;
  }
  // (Several at once aren't sent by the harness; were they, each that asks is answered.)
  const list: any[] = Array.isArray(msg) ? msg : [msg],
    asks = list.filter((m) => m && m.id !== undefined && m.method);
  if (!asks.length) {
    json(202);
    return true;
  }
  const result = (m: any, r: unknown) => ({ jsonrpc: "2.0", id: m.id, result: r });
  const answer = async (m: any): Promise<object> => {
    if (m.method === "initialize") {
      const asked = String(m.params?.protocolVersion || ""),
        chat = readChat(t.chatId);
      return result(m, {
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[1],
        capabilities: { tools: {} },
        serverInfo: {
          name: "archmarshal",
          title: "Archmarshal: a browser, and this project's chats",
          version: "1.1.0",
        },
        instructions: `A browser of your own for pages on this computer: open one (browser_open), take a picture of it (browser_screenshot), click and type (browser_click, browser_type), read it (browser_text) and its console (browser_console), ask how something looks exactly (browser_inspect).${chat?.project ? " The other chats of the user's project: see them (chats_list), message one (chat_send), start a new one as a worker (chat_start, with a model from models_list), read one's answer (chat_read)." : ""}${chat?.loop ? " Keep going: note what you assumed (loop_note), say which items are met (loop_item), and when all are (loop_done)." : ""} ${ownGuide("code")} The user sees every such call live.`,
      });
    }
    if (m.method === "ping") return result(m, {});
    if (m.method === "tools/list")
      return result(m, { tools: [...toolsOf(readChat(t.chatId)), ...(t.research ? [RESEARCH_TOOL] : [])] });
    if (m.method === "tools/call") {
      try {
        const said = await call(
          t,
          String(m.params?.name || ""),
          m.params?.arguments || {},
          String(m.params?._meta?.["claudecode/toolUseId"] || ""),
        );
        return result(m, { content: typeof said === "string" ? [{ type: "text", text: said }] : said });
      } catch (e) {
        return result(m, {
          content: [
            { type: "text", text: e instanceof Refused ? e.message : `That didn't work: ${(e as Error).message}` },
          ],
          isError: true,
        });
      }
    }
    return { jsonrpc: "2.0", id: m.id, error: { code: -32601, message: `Method not found: ${m.method}` } };
  };
  if (asks.length === 1 && asks[0].method === "tools/call") {
    // A call may wait for another chat for minutes: answered as a stream that is kept open, with its one message at the end.
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
    res.write(": working\n\n");
    const beat = setInterval(() => {
      try {
        res.write(": still working\n\n");
      } catch {
        /* gone */
      }
    }, 15_000);
    try {
      res.write(`event: message\ndata: ${JSON.stringify(await answer(asks[0]))}\n\n`);
    } finally {
      clearInterval(beat);
      res.end();
    }
    return true;
  }
  const answers = await Promise.all(asks.map(answer));
  json(200, Array.isArray(msg) ? answers : answers[0]);
  return true;
}
