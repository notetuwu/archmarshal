// The page's live view of a session: the WebSocket at /api/term/ws?id=…, with the output replayed, keys and resizes
// passed in, and a kept password typed on request.
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, type WebSocket } from "ws";
import { secretOf } from "./secrets";
import { type Session, sessions } from "./sessions";
import { clamp } from "./shells";

/** Types the saved terminal's password (and Enter) into its session, when the person presses Enter at a password
 *  question. The password never goes to the page — only the fact that it was typed, or that there is none. */
async function typePassword(s: Session, ws: WebSocket) {
  const say = (text: string) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ t: "note", text }));
  };
  try {
    const pw = s.savedId ? await secretOf(s.savedId) : undefined;
    if (!pw) {
      say("No password is kept for this terminal — keep one in its dialog, and Enter types it at the question.");
      return;
    }
    if (s.alive) s.pty.write(pw + "\r");
  } catch {
    say("The kept password couldn't be read.");
  }
}

/** The WebSocket upgrade for `/api/term/ws?id=…` (main.ts has checked it's this computer before calling). */
let wss: WebSocketServer | null = null;
export function termUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer, url: URL) {
  const s = sessions.get(url.searchParams.get("id") || "");
  if (!s) {
    socket.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
    socket.destroy();
    return;
  }
  wss ??= new WebSocketServer({ noServer: true });
  wss.handleUpgrade(req, socket, head, (ws) => {
    s.clients.add(ws);
    ws.send(
      JSON.stringify({ t: "hello", alive: s.alive, ...(s.exitCode !== undefined ? { exitCode: s.exitCode } : {}) }),
    );
    // (What happened in it so far, as it happened.)
    for (const c of s.chunks) if (ws.readyState === ws.OPEN) ws.send(c);
    ws.on("message", (data, isBinary) => {
      if (isBinary) {
        if (s.alive) s.pty.write(data as Buffer);
        return;
      }
      try {
        const m = JSON.parse(data.toString());
        if (m.t === "resize") s.pty.resize(clamp(m.cols, 80), clamp(m.rows, 24));
        else if (m.t === "auth") void typePassword(s, ws);
      } catch {
        /* not for us */
      }
    });
    const leave = () => s.clients.delete(ws);
    ws.on("close", leave);
    ws.on("error", leave);
  });
}
