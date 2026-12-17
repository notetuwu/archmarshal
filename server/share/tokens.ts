// How guests get in and stay in: invite links, sign-in codes and the session cookie. Only hashes are kept — the
// token itself goes to the guest and is never written down (the same way phone pairing keeps only a device key's
// hash, server/remote.ts). A session belongs to an address, not to one share: a guest with two shared folders signs
// in once and sees both, and a share taken away drops out of their list at once (the shares are read fresh every
// request, server/share/store.ts).
//
//   Invites  data/drive-share-invites.json  a link that works once, for seven days:  { hash, share, expires }
//   Sessions data/drive-share-sessions.json the cookie a signed-in device carries, for fourteen days, ten at most
//                                           per address (the oldest go): { hash, email, expires }
//   Codes    in memory only                 a six-digit code (crypto-random), ten minutes, one use, spent after five
//                                           wrong tries (losing them on a restart costs a guest one code)
//   Tries    in memory only                failed invite/code attempts a minute, per visitor and overall (limits.ts)
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { writeWhole } from "../files";
import { DATA } from "../store";
import { LIMITS, count, note, resetLimits } from "./limits";

const INVITES = () => path.join(DATA, "drive-share-invites.json");
const SESSIONS = () => path.join(DATA, "drive-share-sessions.json");
const DEVICES = () => path.join(DATA, "drive-share-devices.json");
export const COOKIE = "am_share";
export const DEVICE_COOKIE = "am_share_device";
export const INVITE_MS = 7 * 86_400_000; // an invite link lasts a week…
export const SESSION_MS = 14 * 86_400_000; // …and a session two weeks
export const DEVICE_MS = 180 * 86_400_000; // a device that had access may ask for a code for half a year after
export const CODE_MS = 10 * 60_000; // a code lasts ten minutes
export const TRIES_MAX = 8; // …and eight wrong tries a minute at most, per address

const hash = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
const newToken = (bytes: number) => crypto.randomBytes(bytes).toString("base64url");

interface Invite {
  hash: string;
  share: string;
  expires: number;
}
interface Session {
  hash: string;
  email: string;
  expires: number;
}
function readTokens<T extends { hash: string; expires: number }>(file: string): T[] {
  try {
    const s = JSON.parse(fs.readFileSync(file, "utf8"));
    return Array.isArray(s)
      ? s.filter((x): x is T => !!x && typeof x.hash === "string" && typeof x.expires === "number")
      : [];
  } catch {
    return [];
  }
}
function writeTokens(file: string, list: unknown[]) {
  writeWhole(file, JSON.stringify(list, null, 2));
}

// Invites ------------------------------------------------------------------

/** A new single-use invite link for a share: the token for the guest, only its hash kept here. */
export function issueInvite(shareId: string): { token: string; expires: number } {
  const token = newToken(18),
    expires = Date.now() + INVITE_MS;
  const list = readTokens<Invite>(INVITES()).filter((x) => x.expires > Date.now()); // spent or expired ones are dropped as they go
  list.push({ hash: hash(token), share: shareId, expires });
  writeTokens(INVITES(), list);
  return { token, expires };
}

/** Redeems an invite link: the share it was made for, or null when the token isn't one of ours, is spent, or has
 *  expired. One use: the invite is gone as soon as it's redeemed, however it went. */
export function redeemInvite(token: string): { shareId: string } | null {
  if (!token) return null;
  const list = readTokens<Invite>(INVITES());
  const hit = list.find((x) => x.hash === hash(token) && x.expires > Date.now() && typeof x.share === "string");
  if (!hit) return null;
  writeTokens(
    INVITES(),
    list.filter((x) => x !== hit),
  );
  return { shareId: hit.share };
}

/** Forgets the unused links of a share (it was taken away), or of every share. */
export function dropInvites(shareId?: string): void {
  writeTokens(INVITES(), shareId === undefined ? [] : readTokens<Invite>(INVITES()).filter((x) => x.share !== shareId));
}

// Sessions -----------------------------------------------------------------

/** Signs an address out on every device (nothing is shared with it any more), or everyone; its code goes too. */
export function dropSessions(email?: string): void {
  writeTokens(SESSIONS(), email === undefined ? [] : readTokens<Session>(SESSIONS()).filter((x) => x.email !== email));
  writeTokens(DEVICES(), email === undefined ? [] : readTokens<Session>(DEVICES()).filter((x) => x.email !== email));
  if (email === undefined) codes.clear();
  else codes.delete(email);
}

// Devices: a browser that has been signed in keeps a second cookie, which lets it in nowhere: it only says which address
// it had access as, so it may ask for a code for that address once its session is over. Any other visitor can't ask for
// anything: they need an invite link. Taken away with the address's last share, like its sessions.

/** Remembers a device for an address: the cookie for it, only its hash kept here. */
export function rememberDevice(email: string): string {
  const key = newToken(32);
  const list = readTokens<Session>(DEVICES()).filter((x) => x.expires > Date.now());
  const mine = list.filter((x) => x.email === email).sort((a, b) => a.expires - b.expires);
  const drop = new Set(mine.slice(0, Math.max(0, mine.length - (LIMITS.sessionsPerAddress - 1))));
  writeTokens(DEVICES(), [
    ...list.filter((x) => !drop.has(x)),
    { hash: hash(key), email, expires: Date.now() + DEVICE_MS },
  ]);
  return key;
}
/** The address a device had access as, or null for one that never had any. */
export function deviceEmail(cookie: string): string | null {
  if (!cookie) return null;
  return (
    readTokens<Session>(DEVICES()).find(
      (x) => x.hash === hash(cookie) && x.expires > Date.now() && typeof x.email === "string",
    )?.email || null
  );
}

/** Signs a device in for an address: a cookie for the guest, only its hash kept here. */
export function startSession(email: string): { key: string; expires: number } {
  const key = newToken(32),
    expires = Date.now() + SESSION_MS;
  let list = readTokens<Session>(SESSIONS()).filter((x) => x.expires > Date.now());
  // (Ten at most per address: the oldest of theirs go first.)
  const mine = list.filter((x) => x.email === email).sort((a, b) => a.expires - b.expires);
  const drop = new Set(mine.slice(0, Math.max(0, mine.length - (LIMITS.sessionsPerAddress - 1))));
  list = list.filter((x) => !drop.has(x));
  list.push({ hash: hash(key), email, expires });
  writeTokens(SESSIONS(), list);
  return { key, expires };
}

/** The address a request's cookie signs in (its hash looked up; the cookie itself is never kept), or null. */
export function sessionEmail(cookie: string): string | null {
  if (!cookie) return null;
  const hit = readTokens<Session>(SESSIONS()).find(
    (x) => x.hash === hash(cookie) && x.expires > Date.now() && typeof x.email === "string",
  );
  return hit ? hit.email : null;
}
/** Signs a device out: its session is forgotten (nothing happens for a cookie that isn't one). */
export function endSession(cookie: string): void {
  if (!cookie) return;
  const list = readTokens<Session>(SESSIONS());
  const left = list.filter((x) => x.hash !== hash(cookie) && x.expires > Date.now());
  if (left.length !== list.length) writeTokens(SESSIONS(), left);
}
/** One cookie of a request's Cookie header. */
export function cookieIn(header: unknown, name: string): string {
  for (const part of String(header || "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return /^[\w-]{1,100}$/.test(v.join("=")) ? v.join("=") : "";
  }
  return "";
}

// Codes --------------------------------------------------------------------

const codes = new Map<string, { hash: string; expires: number; wrong: number }>(); // address → its code, hashed

/** A six-digit code for an address, crypto-random (any code it had is replaced). */
export function issueCode(email: string): string {
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  codes.set(email, { hash: hash(code), expires: Date.now() + CODE_MS, wrong: 0 });
  return code;
}
/** Checks a code for an address. One use: spent when it's right — and spent too after five wrong tries, whoever made
 *  them, so it can't be ground out however many visitors try (a new one has to be asked for). */
export function checkCode(email: string, code: string): boolean {
  const hit = codes.get(email);
  if (!hit || hit.expires <= Date.now()) {
    codes.delete(email);
    return false;
  }
  const ok = crypto.timingSafeEqual(Buffer.from(hit.hash), Buffer.from(hash(String(code || ""))));
  if (ok) codes.delete(email);
  else if (++hit.wrong >= LIMITS.triesPerCode) codes.delete(email);
  return ok;
}

// Failed tries (limits.ts) --------------------------------------------------

/** True while this visitor may try again: eight failed invite/code attempts a minute each, and a limit overall. */
export function mayTry(client: string): boolean {
  return (
    count(`fail:${client}`, LIMITS.failsPerClient.ms) < LIMITS.failsPerClient.max &&
    count("fail:*", LIMITS.failsOverall.ms) < LIMITS.failsOverall.max
  );
}
export function failTry(client: string) {
  note(`fail:${client}`);
  note("fail:*");
}
/** For tests: forgets every count. */
export function resetTries() {
  resetLimits();
}
