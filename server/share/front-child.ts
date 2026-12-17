// The front's process (front.ts starts it, locked: server/locked.ts): the share server, answering with what Archmarshal
// says over the channel between them. It can read what's shared and the built page, and nothing else; it knows no
// address, no sign-in and no setting but what a request in hand brings with it.
import type { Desk } from "./desk";
import { LIMITS } from "./limits";
import { listenFrom, shareServer } from "./listen";

let seq = 0,
  base = "";
const asked = new Map<number, { ok: (v: any) => void; no: (e: Error) => void }>();
const ask = (call: string, ...args: unknown[]) =>
  new Promise<any>((ok, no) => {
    const id = ++seq;
    asked.set(id, { ok, no });
    process.send!({ id, call, args });
  });
const desk: Desk = {
  ask: (a) => ask("ask", a),
  kept: (a, entries) => ask("kept", a, entries),
  begin: (a, length) => ask("begin", a, length),
  piece: (id, bytes) => ask("piece", id, bytes),
  end: (id) => ask("end", id),
  drop: (id) => ask("drop", id),
  log: (who, method, address, status) => {
    process.send!({ call: "log", args: [who, method, address.slice(0, 2000), status] });
  },
  base: () => base,
};
const server = shareServer(desk);

process.on("message", (m: any) => {
  if (m.id !== undefined) {
    const w = asked.get(m.id);
    asked.delete(m.id);
    if (m.error) w?.no(Object.assign(new Error(m.error.message), m.error.status ? { status: m.error.status } : {}));
    else w?.ok(m.value);
  } else if (m.do === "listen") {
    base = m.base;
    listenFrom(server, m.port, m.exact).then(
      (port) => process.send!({ did: "listen", port }),
      (e) => process.send!({ did: "listen", error: (e as Error).message }),
    );
  } else if (m.do === "base") base = m.base;
  else if (m.do === "ping") process.send!({ did: "pong" });
  else if (m.do === "leave") {
    // (Another one takes the port, with other folders to read: what's under way here is finished first.)
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), LIMITS.bodyMs + 2 * 3_600_000).unref();
    process.send!({ did: "leave" });
  }
});
process.on("disconnect", () => process.exit(0));
process.send!({ did: "start" });
