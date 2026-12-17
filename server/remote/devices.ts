// The paired phones (data/remote.json) and telling who a request comes from: this computer's own page, or a paired
// device with its cookie.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { IncomingMessage } from "node:http";
import { DATA } from "../store";

export const FILE = path.join(DATA, "remote.json"),
  COOKIE = "am_device",
  PAIR_MS = 10 * 60_000;
export interface Device {
  id: string;
  name: string;
  key: string;
  added: number;
  seen: number;
}
export interface State {
  on: boolean;
  devices: Device[];
}
export const hash = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
/** The file as last read or written (only Archmarshal writes it): read once, not on every request from a phone. */
let kept: State | null = null;
function peek(): State {
  if (kept) return kept;
  try {
    const s = JSON.parse(fs.readFileSync(FILE, "utf8"));
    kept = {
      on: s.on === true,
      devices: Array.isArray(s.devices) ? s.devices.filter((d: Device) => d && typeof d.key === "string") : [],
    };
  } catch {
    kept = { on: false, devices: [] };
  }
  return kept;
}
/** The state, a copy of the caller's own to change and write. */
export const read = (): State => structuredClone(peek());
export function write(s: State) {
  fs.mkdirSync(DATA, { recursive: true });
  kept = null;
  fs.writeFileSync(FILE, JSON.stringify(s, null, 2), { mode: 0o600 });
  kept = structuredClone(s);
}

const localHost = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
/** Headers a proxy puts on what it passes on (Tailscale sets X-Forwarded-For itself, on every request). */
const PASSED_ON = ["x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "forwarded", "tailscale-user-login"];
/** The request is for this computer's own address (what the page opened here uses), and was made here. The Host alone
 *  doesn't say so: it's whatever the visitor wrote, and Tailscale passes it on as it is. (Until 2026-12-15 any device of
 *  the tailnet could write "Host: localhost" and was taken for this computer, unpaired, terminals included.) */
export const isLocalHost = (req: IncomingMessage) =>
  localHost.test(req.headers.host || "") && !PASSED_ON.some((h) => req.headers[h] !== undefined);
export function cookieOf(req: IncomingMessage): string {
  for (const part of String(req.headers.cookie || "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === COOKIE) {
      try {
        return decodeURIComponent(v.join("="));
      } catch {
        return "";
      }
    }
  }
  return "";
}
let lastSeenWrite = 0;
/** The paired device a request comes from (with phone access on), else null. Its page's own requests only: one that
 *  names another site as its origin is refused, whatever cookie it carries. */
export function deviceOf(req: IncomingMessage): Device | null {
  const key = cookieOf(req);
  if (!peek().on || !key) return null;
  const origin = req.headers.origin;
  if (origin && origin.replace(/^https?:\/\//, "") !== req.headers.host) return null;
  const s = read(),
    mine = Buffer.from(hash(key)),
    d = s.devices.find((x) => crypto.timingSafeEqual(Buffer.from(x.key), mine));
  if (d && Date.now() - lastSeenWrite > 60_000) {
    lastSeenWrite = Date.now();
    d.seen = Date.now();
    write(s);
  }
  return d || null;
}
