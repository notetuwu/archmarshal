// A terminal's line to its session on the server (server/term/, GET /api/term/ws): its output written in, what the
// server says (ended, gone, a note), and when the line breaks, looked for and tried again with a longer wait each time.
import i18n from "i18next";
import type { Terminal as XTerm } from "@xterm/xterm";
import type { TermEvent, TermInfo } from "../../shared/term";
import { api } from "../api";
import type { Net } from "./types";

export function connectTerm({
  id,
  t,
  ws,
  stopped,
  setNet,
  sendResize,
  note,
}: {
  id: string;
  t: XTerm;
  ws: { current: WebSocket | null };
  /** Whether the terminal was put away (nothing more is done then). */ stopped: () => boolean;
  setNet: (n: Net) => void;
  sendResize: (force?: boolean) => void;
  note: (text: string) => void;
}) {
  let attempt = 0;
  const connect = () => {
    if (stopped()) return;
    const socket = new WebSocket(
      `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/term/ws?id=${id}`,
    );
    socket.binaryType = "arraybuffer";
    ws.current = socket;
    socket.onopen = () => {
      attempt = 0;
      setNet("on");
      sendResize(true);
    };
    socket.onmessage = (e) => {
      if (typeof e.data === "string") {
        let m: TermEvent;
        try {
          m = JSON.parse(e.data);
        } catch {
          return;
        }
        if (m.t === "hello") {
          if (!m.alive) setNet("end");
        } else if (m.t === "exit") {
          t.write(
            `\r\n\x1b[90m${m.code ? i18n.t("projects:term.endedCode", { code: m.code }) : i18n.t("projects:term.ended")}\x1b[0m\r\n`,
          );
          setNet("end");
        } else if (m.t === "gone") setNet("gone");
        else if (m.t === "note") note(m.text);
      } else t.write(new Uint8Array(e.data));
    };
    socket.onclose = () => {
      ws.current = null;
      if (stopped()) return;
      setNet("retry");
      // (The session may still be there — a reload, a dropped connection — or gone for good: the server
      // restarted. Looked for, then tried again with a longer wait each time.)
      api<{ sessions: TermInfo[] }>("/api/term")
        .then(({ sessions }) => {
          if (stopped()) return;
          if (!sessions.some((s) => s.id === id)) return setNet("gone");
          setTimeout(
            () => {
              if (!stopped()) connect();
            },
            Math.min(5000, 400 * 2 ** attempt++),
          );
        })
        .catch(() => {
          if (!stopped()) setTimeout(() => connect(), 2000);
        });
    };
  };
  connect();
}
