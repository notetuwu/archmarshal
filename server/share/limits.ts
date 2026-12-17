// How much anyone may ask of the share server (server/share/guest.ts, server.ts): counters over sliding windows, in
// memory only (a restart forgets them, which only ever gives a little more room). Keyed by what's limited — a client,
// an address, or everyone at once — so one person hammering can't get far, and many together can't either.
//
// The client: the share server answers only this computer (127.0.0.1); from outside, requests come through Tailscale
// Funnel, whose proxy (tailscaled, on this computer) adds the visitor's address as the last X-Forwarded-For entry.
// That header is believed only from a loopback socket — a request can't reach this server any other way — and only
// its last entry (the one the proxy added; earlier ones are whatever the visitor sent). Without it every outside
// visitor would count as one, so the per-client limits are backed by per-address and overall ones that hold anyway.
import type { IncomingMessage } from "node:http";

const windows = new Map<string, number[]>();

/** The visitor's address, as well as it can be told (see above). */
export function clientOf(req: IncomingMessage): string {
  const sock = req.socket?.remoteAddress || "";
  const loopback = sock === "127.0.0.1" || sock === "::1" || sock === "::ffff:127.0.0.1";
  const fwd = req.headers["x-forwarded-for"];
  const last = (Array.isArray(fwd) ? fwd.join(",") : fwd || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .pop();
  return loopback && last && /^[\d.:a-fA-F]{2,45}$/.test(last) ? network(last) : sock || "unknown";
}
/** An IPv6 visitor counts by their network (the first 64 bits): one connection at home has billions of addresses in it,
 *  and could otherwise take a new one for every request. An IPv4 address counts as it is. */
function network(ip: string): string {
  const v4 = ip.match(/(\d+\.\d+\.\d+\.\d+)$/)?.[1];
  if (v4 || !ip.includes(":")) return v4 || ip;
  const [head, tail = ""] = ip.toLowerCase().split("::"),
    a = head.split(":").filter(Boolean),
    b = tail.split(":").filter(Boolean);
  const all = ip.includes("::") ? [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b] : a;
  return `${all
    .slice(0, 4)
    .map((x) => x.replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}

/** How many times `key` was counted within the last `ms`. */
export function count(key: string, ms: number): number {
  const now = Date.now(),
    list = (windows.get(key) || []).filter((t) => now - t < ms);
  if (list.length) windows.set(key, list);
  else windows.delete(key);
  return list.length;
}
/** Counts one for `key` now. */
export function note(key: string): void {
  const list = windows.get(key) || [];
  list.push(Date.now());
  // (A key never holds more than it could need: the longest window here is a day, the highest limit a few thousand.)
  if (list.length > 5000) list.splice(0, list.length - 5000);
  windows.set(key, list);
  sweep();
}
/** The longest window there is: a key not counted for this long is forgotten. */
const LONGEST = 3_600_000,
  KEYS_MAX = 50_000;
let swept = 0;
/** Keeps the table small: what's past every window goes (looked at once a minute), and never more than KEYS_MAX keys,
 *  the oldest going first. (On 2026-12-15 nothing was ever forgotten: anyone could fill the memory.) */
function sweep() {
  const now = Date.now();
  if (now - swept > 60_000) {
    swept = now;
    for (const [k, l] of windows) if (now - (l[l.length - 1] || 0) > LONGEST) windows.delete(k);
  }
  while (windows.size > KEYS_MAX) windows.delete(windows.keys().next().value!);
}
/** How many keys are kept (tests). */
export const keysKept = () => windows.size;
/** True while `key` is under `max` within `ms`; counts this one when it is. */
export function take(key: string, max: number, ms: number): boolean {
  if (count(key, ms) >= max) return false;
  note(key);
  return true;
}
/** Forgets every counter (tests). */
export function resetLimits(): void {
  windows.clear();
}

/** At most `max` of these at once; more wait in line, and past `line` waiting they're refused (429). For what costs the
 *  computer real work (thumbnails, previews), which a guest could otherwise ask for hundreds of times at once. */
export function gate(max: number, line: number) {
  let on = 0;
  const waiting: (() => void)[] = [];
  return async <T>(work: () => Promise<T>): Promise<T> => {
    if (on < max) on++;
    else {
      if (waiting.length >= line) throw Object.assign(new Error("Too many requests. Wait a minute."), { status: 429 });
      await new Promise<void>((go) => waiting.push(go));
    }
    try {
      return await work();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else on--;
    }
  };
}

/** Requests whose body may take its time: uploads of signed-in guests (server.ts ends every other one that dawdles). */
export const mayDawdle = new WeakSet<IncomingMessage>();

// The limits themselves, in one place for a reviewer to see.
export const LIMITS = {
  /** Requests of any kind, per client a minute (a first page load is a few dozen). */
  requests: { max: 600, ms: 60_000 },
  /** Requests under way at once, per client (a folder of pictures asks for a hundred thumbnails together). */
  atOnce: 150,
  /** How long a request's body may take to arrive, uploads aside; and how long an upload may send nothing. */
  bodyMs: 15_000,
  uploadIdleMs: 60_000,
  /** Failed invite links or codes: per client a minute, and overall a minute. (A code is spent after triesPerCode
   *  anyway: the overall one is only a ceiling, high enough that a few visitors can't lock everyone else out.) */
  failsPerClient: { max: 8, ms: 60_000 },
  failsOverall: { max: 300, ms: 60_000 },
  /** Wrong tries at one code before it's spent (a new one has to be asked for). */
  triesPerCode: 5,
  /** Codes mailed: per address a minute and an hour, per client an hour, overall an hour (mails really sent). */
  codesPerAddressMinute: { max: 1, ms: 60_000 },
  codesPerAddressHour: { max: 5, ms: 3_600_000 },
  codesPerClientHour: { max: 10, ms: 3_600_000 },
  codesOverallHour: { max: 40, ms: 3_600_000 },
  /** Uploads per guest: files and bytes in a day (a holiday's photos and videos fit; the owner can reset it in
   *  Settings → Sharing), and at once. */
  uploadFilesPerDay: 5000,
  uploadBytesPerDay: 50 * 1024 ** 3,
  uploadsAtOnce: 6,
  /** Room an upload must leave free on the disk it goes to. */
  diskKeepFree: 10 * 1024 ** 3,
  /** Sessions one address may hold at once (the oldest go). */
  sessionsPerAddress: 10,
};
