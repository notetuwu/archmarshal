// What a language server sends a connection: its own requests to the client are answered here (CodeMirror's client
// only takes replies and notifications); the rest goes on to the client.
import { baseName } from "../files";
import type { Conn } from "./conn";
import { toUri } from "./uri";

export function answerServer(c: Conn, text: string) {
  let m: { id?: number | string; method?: string; params?: any };
  try {
    m = JSON.parse(text);
  } catch {
    return;
  }
  if (m.method === "archmarshal/exit") {
    c.message = m.params?.message || "";
    return;
  }
  if (m.method && m.id != null) {
    const reply = (result: unknown, error?: { code: number; message: string }) =>
      c.ws?.readyState === WebSocket.OPEN &&
      c.ws.send(JSON.stringify({ jsonrpc: "2.0", id: m.id, ...(error ? { error } : { result }) }));
    switch (m.method) {
      case "workspace/configuration":
        return reply((m.params?.items || []).map(() => null));
      case "workspace/workspaceFolders":
        return reply([{ uri: toUri(c.root), name: baseName(c.root) }]);
      case "workspace/applyEdit":
        c.owner.applyEdit(m.params?.edit).then(
          (n) => reply({ applied: n >= 0 }),
          () => reply({ applied: false }),
        );
        return;
      case "workspace/diagnostic/refresh":
        c.touched();
        return reply(null);
      case "client/registerCapability":
      case "client/unregisterCapability":
      case "window/workDoneProgress/create":
      case "window/showMessageRequest":
      case "workspace/semanticTokens/refresh":
      case "workspace/inlayHint/refresh":
      case "workspace/codeLens/refresh":
        return reply(null);
      default:
        return reply(null, { code: -32601, message: "Not handled" });
    }
  }
  for (const h of c.handlers) h(text);
}
