// The routes of /api/remote: pairing a phone with a code, and (on this computer only) phone access on or off, the
// devices, and setting Tailscale up.
import crypto from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { COOKIE, deviceOf, hash, PAIR_MS, read, write } from "./devices";
import { setup, startSetup } from "./setup";
import { tailscale } from "./tailscale";

let pairing: { key: string; until: number } | null = null;
let tries: number[] = [];
/** /api/remote… False: not one of them. `local`: the request comes from this computer's own page. */
export async function handleRemote(
  req: IncomingMessage,
  res: ServerResponse,
  p: string,
  local: boolean,
  body: () => Promise<any>,
): Promise<boolean> {
  if (p !== "/api/remote" && !p.startsWith("/api/remote/")) return false;
  const json = (status: number, b: unknown, headers: Record<string, string> = {}) => {
    res.writeHead(status, { "Content-Type": "application/json", ...headers }).end(JSON.stringify(b));
  };
  const method = req.method || "GET";
  if (p === "/api/remote/me") {
    json(200, { paired: local || !!deviceOf(req) });
    return true;
  }
  if (p === "/api/remote/claim" && method === "POST") {
    // (A few wrong codes a minute at most: a code can't be guessed by trying.)
    tries = tries.filter((t) => Date.now() - t < 60_000);
    if (tries.length >= 8) {
      json(429, { error: "Too many tries. Wait a minute." });
      return true;
    }
    const b = await body().catch(() => ({})),
      token = String(b?.token || "");
    const s = read();
    if (!s.on || !pairing || Date.now() > pairing.until || !token || hash(token) !== pairing.key) {
      tries.push(Date.now());
      json(403, { error: "This code isn't valid (any more). Make a new one in Settings → Phone on your computer." });
      return true;
    }
    pairing = null;
    const key = crypto.randomBytes(32).toString("base64url"),
      ua = String(req.headers["user-agent"] || "");
    const name =
      String(b?.name || "")
        .trim()
        .slice(0, 40) ||
      (/iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android phone" : "Phone");
    s.devices.push({ id: crypto.randomUUID().slice(0, 8), name, key: hash(key), added: Date.now(), seen: Date.now() });
    write(s);
    json(
      200,
      { ok: true },
      { "Set-Cookie": `${COOKIE}=${key}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${400 * 86400}` },
    );
    return true;
  }
  // The rest only on this computer.
  if (!local) {
    json(403, { error: "This is set on the computer itself." });
    return true;
  }
  const s = read();
  if (p === "/api/remote" && method === "GET") {
    json(200, {
      on: s.on,
      devices: s.devices.map(({ key: _k, ...d }) => d),
      pairing: pairing && Date.now() < pairing.until ? { until: pairing.until } : null,
      setup,
      tailscale: await tailscale(Number(/:(\d+)$/.exec(req.headers.host || "")?.[1]) || 0),
    });
    return true;
  }
  if (p === "/api/remote" && method === "PUT") {
    s.on = (await body())?.on === true;
    if (!s.on) pairing = null;
    write(s);
    json(200, { on: s.on });
    return true;
  }
  if (p === "/api/remote/pair" && method === "POST") {
    if (!s.on) {
      json(409, { error: "Switch on phone access first." });
      return true;
    }
    const token = crypto.randomBytes(18).toString("base64url");
    pairing = { key: hash(token), until: Date.now() + PAIR_MS };
    json(200, { token, until: pairing.until });
    return true;
  }
  if (p === "/api/remote/setup" && method === "POST") {
    const port = Number((await body())?.port);
    if (!(port > 0 && port < 65536)) {
      json(400, { error: "Which port?" });
      return true;
    }
    startSetup(port);
    json(200, { setup });
    return true;
  }
  const m = p.match(/^\/api\/remote\/devices\/([\w-]+)$/);
  if (m && method === "DELETE") {
    s.devices = s.devices.filter((d) => d.id !== m[1]);
    write(s);
    json(200, { ok: true });
    return true;
  }
  json(404, { error: "Not found" });
  return true;
}
