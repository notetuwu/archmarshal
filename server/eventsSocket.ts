// The page's long-lived streams over one WebSocket (src/eventSocket.ts). A browser keeps at most six HTTP/1.1
// connections open to one address, across all its tabs; each stream (what's under way, the runs, the loops, each
// folder's changes, each chat being followed) held one, and with six of them open the next request (opening a chat)
// waited for ever. A WebSocket doesn't count against those six, and carries all of a tab's streams.
//
// The page says { t: "sub", id, url } and { t: "unsub", id }; it's told { t: "data", id, data } for each event (an SSE
// message's data, or a line of an NDJSON answer) and { t: "end", id, status?, error? } when the stream ends (status:
// it wasn't 2xx, with the error the answer gave).
//
// Each stream is asked of this server itself, over the loopback, with the headers the socket was opened with (Host,
// Origin, cookie, what a proxy put on): it's let in or refused by the same checks as if the page had asked it over
// HTTP, so the socket reaches nothing its page couldn't. Only the GET streams listed below.
import http from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, type WebSocket } from "ws";

/** The streams that may be carried. */
const STREAMS = [
  /^\/api\/activity\/events$/,
  /^\/api\/runs\/watch$/,
  /^\/api\/loop\/watch$/,
  /^\/api\/code\/watch$/,
  /^\/api\/runs\/[^/]+\/events$/,
  /^\/api\/voice\/[^/]+\/text$/,
];
/** Headers of the socket's own request that aren't passed on to each stream. */
const DROPPED = new Set([
  "connection",
  "upgrade",
  "content-length",
  "transfer-encoding",
  "keep-alive",
  "te",
  "trailer",
  "proxy-connection",
]);
const MOST_STREAMS = 64;

let wss: WebSocketServer | null = null;

/** The WebSocket upgrade for /api/events/ws (main.ts has checked the request may use the API). `port`: this server's. */
export function eventsUpgrade(req: http.IncomingMessage, socket: Duplex, head: Buffer, port: number) {
  const headers: http.OutgoingHttpHeaders = {};
  for (const [k, v] of Object.entries(req.headers))
    if (v !== undefined && !DROPPED.has(k) && !k.startsWith("sec-websocket-")) headers[k] = v;
  headers.accept = "text/event-stream, application/x-ndjson";
  wss ??= new WebSocketServer({ noServer: true, perMessageDeflate: false });
  wss.handleUpgrade(req, socket, head, (ws) => serve(ws, headers, port));
}

function serve(ws: WebSocket, headers: http.OutgoingHttpHeaders, port: number) {
  const streams = new Map<number, http.ClientRequest>();
  const say = (m: unknown) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m));
  };
  const end = (id: number, more: { status?: number; error?: string } = {}) => {
    if (streams.delete(id)) say({ t: "end", id, ...more });
  };
  ws.on("message", (raw, binary) => {
    if (binary) return;
    let m: { t?: string; id?: unknown; url?: unknown };
    try {
      m = JSON.parse(raw.toString());
    } catch {
      return;
    }
    const id = Number(m.id);
    if (!Number.isSafeInteger(id) || id <= 0) return;
    if (m.t === "unsub") {
      const r = streams.get(id);
      streams.delete(id);
      r?.destroy();
      return;
    }
    if (m.t !== "sub" || streams.has(id)) return;
    const url = typeof m.url === "string" ? m.url : "";
    let p: URL | null = null;
    try {
      p = url.startsWith("/") && !url.startsWith("//") ? new URL(url, "http://localhost") : null;
    } catch {
      /* not one */
    }
    if (!p || !STREAMS.some((re) => re.test(p!.pathname)))
      return say({ t: "end", id, status: 404, error: "Not a stream." });
    if (streams.size >= MOST_STREAMS) return say({ t: "end", id, status: 429, error: "Too many streams." });
    const r = http.request({
      host: "127.0.0.1",
      port,
      method: "GET",
      path: p.pathname + p.search,
      headers,
      agent: false,
    });
    streams.set(id, r);
    r.on("response", (res) => {
      if (streams.get(id) !== r) {
        res.destroy();
        return;
      }
      const status = res.statusCode || 0;
      if (status < 200 || status >= 300) {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (c: string) => {
          if (body.length < 65536) body += c;
        });
        res.on("end", () => {
          let error = "";
          try {
            error = String(JSON.parse(body)?.error || "");
          } catch {
            error = body.slice(0, 300);
          }
          end(id, { status, error: error || `${status} ${res.statusMessage || ""}`.trim() });
        });
        res.on("error", () => end(id, { status }));
        return;
      }
      const sse = String(res.headers["content-type"] || "").startsWith("text/event-stream");
      let buf = "",
        data: string[] = [];
      res.setEncoding("utf8");
      res.on("data", (c: string) => {
        if (streams.get(id) !== r) return;
        buf += c;
        let nl;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).replace(/\r$/, "");
          buf = buf.slice(nl + 1);
          if (!sse) {
            if (line.trim()) say({ t: "data", id, data: line });
            continue;
          }
          // (Server-sent events: "data:" lines make one message, a blank line sends it, ":" is a comment.)
          if (!line) {
            if (data.length) say({ t: "data", id, data: data.join("\n") });
            data = [];
          } else if (line.startsWith("data:")) data.push(line.slice(line[5] === " " ? 6 : 5));
        }
      });
      res.on("end", () => {
        if (!sse && buf.trim() && streams.get(id) === r) say({ t: "data", id, data: buf });
        end(id);
      });
      res.on("error", () => end(id));
      res.on("close", () => end(id));
    });
    r.on("error", (e) => end(id, { status: 502, error: e.message }));
    r.end();
  });
  // (A ping now and then: whatever is in between keeps a quiet socket open, and a page that's gone is noticed.)
  let alive = true;
  ws.on("pong", () => {
    alive = true;
  });
  const beat = setInterval(() => {
    if (!alive) {
      ws.terminate();
      return;
    }
    alive = false;
    try {
      ws.ping();
    } catch {
      /* closing */
    }
  }, 25_000);
  const gone = () => {
    clearInterval(beat);
    for (const r of streams.values()) r.destroy();
    streams.clear();
  };
  ws.on("close", gone);
  ws.on("error", gone);
}
