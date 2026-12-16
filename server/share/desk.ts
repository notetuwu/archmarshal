// What the share server's front (guest.ts) asks of Archmarshal: who a visitor is, what they may reach, and everything
// that writes something down. The front answers the internet from a process of its own that can read nothing but what's
// shared, and write nothing at all (front.ts); so every decision is made here, on Archmarshal's side, and what the front
// says is taken as a visitor's own word: each question comes with the visitor's cookies and is checked from the start.
//
//   GET    /api/theme               the owner's colours
//   POST   /inv/:token              the invite is spent, and sets the session cookie
//   GET    /api/known               the address this device had access as, or none
//   POST   /request-code            a six-digit code mailed to that address, ten minutes
//   POST   /verify-code             { code } → the session cookie, like an invite
//          (Only from a device that had access before, tokens.ts: anyone else can ask for nothing, and needs an invite.)
//   POST   /sign-out                this device's session ended, its cookie cleared
//   Signed in:
//   GET    /api/me                  the guest's address             GET /api/wallpaper/…   the owner's background
//   GET    /api/drive/state         the shares, as drives
//   GET    /api/drive/list?drive=&dir=&q=  · /children?drive=&dir=      a folder, and whether they may upload into it
//   GET    /api/drive/file?drive=&path=[&download=1]  · /preview · /thumb   a file
//   GET    /api/drive/notes?drive=&rel=  · /folder-colours?drive=  · /activity (always empty)
//   POST   /api/drive/upload?drive=&dir=&name=   a new file, where an "upload" share or override says so
//
// The shares and overrides are read fresh from the store for every question: a share taken away fails on the very next
// request. Errors say nothing of this computer (its paths, its user).
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { DATA } from "../store";
import { recordActivity } from "../drive/activity";
import { entryOf } from "../drive/files";
import { folderColours } from "../drive/folder-colours";
import { getNote } from "../drive/notes";
import { PathError } from "../drive/safe";
import { thumbnail } from "../drive/thumb";
import { folderIn, GONE, guestOf, hidden, kept, mayUpload, placeIn, type Guest } from "./access";
import { gate, LIMITS, take } from "./limits";
import { logAccess } from "./log";
import { baseFor, deliverMail } from "./mail";
import { guestTheme } from "./page";
import { containedIn, shareOf, sharesWithEmail, touchShare } from "./store";
import { checkCode, COOKIE, cookieIn, deviceEmail, DEVICE_COOKIE, DEVICE_MS, endSession, failTry, issueCode, mayTry, redeemInvite, rememberDevice, SESSION_MS, startSession } from "./tokens";
import { refusedFolder } from "./upload-names";
import { addToUpload, beginUpload, dropUpload, dropUploads, endUpload } from "./uploads";

/** A visitor's request, as the front hands it over. `address`: path and query. `code`: what they typed (asked for). */
export interface Ask { method: string; address: string; cookie: string; client: string; code?: string }
/** What the front answers with: this JSON; a file it may read; its preview; these bytes; a folder's list (what kept()
 *  leaves of it); or nothing yet, the code they typed is wanted. */
export type Reply =
  | { do: "json"; status: number; body: unknown; cookies?: string[]; who?: string | null }
  | { do: "file"; full: string; download: boolean; who: string }
  | { do: "preview"; full: string; who: string }
  | { do: "bytes"; bytes: Uint8Array; type: string; keep: number; who: string }
  | { do: "list"; folder: string; rel: string; q: string; folders: boolean; upload: boolean; who: string }
  | { do: "code" };
export interface Desk {
  ask(a: Ask): Promise<Reply>;
  /** Which of a folder's entries the visitor may know of (`a`: the request the list is for). */
  kept(a: Ask, entries: { name: string; dir: boolean }[]): Promise<number[]>;
  /** An upload: begun (its id, or the refusal), piece by piece, and ended or dropped. */
  begin(a: Ask, length: string | undefined): Promise<{ id: string; who: string } | { refused: Reply }>;
  piece(id: string, bytes: Uint8Array): Promise<void>;
  end(id: string): Promise<Reply>;
  drop(id: string): Promise<void>;
  log(who: string | null, method: string, address: string, status: number): void;
  /** The public address, for the Origin check ("" when there's none). */
  base(): string;
}

const no = (status: number, message: string) => Object.assign(new Error(message), { status });
const json = (status: number, body: unknown, who: string | null = null, cookies?: string[]): Reply => ({ do: "json", status, body, who, ...(cookies ? { cookies } : {}) });
/** (Only what was written for a guest to read is said: anything else could name this computer's folders.) */
function refusal(e: unknown, who: string | null = null): Reply {
  if ((e as { damaged?: true }).damaged) return json(503, { error: "Nothing can be opened right now. Try again later." }, who);
  const status = e instanceof PathError ? 400 : (e as { status?: number }).status || 500;
  if (status === 500) console.error("[share]", e);
  return json(status, { error: status === 500 ? "Something went wrong." : (e as Error).message }, who);
}

const cookie = (name: string, value: string, ms: number) => `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${ms / 1000}`;
const urlOf = (a: Ask) => new URL(String(a.address), "http://share");
/** The share a request names, if it's theirs. */
const shareIn = (g: Guest, url: URL) => g.shares.find((x) => x.id === (url.searchParams.get("drive") || ""));
/** Thumbnails being made: two at once for all guests together, the rest wait. */
const work = gate(2, 300);

async function answer(a: Ask, url: URL, say: (who: string) => void): Promise<Reply> {
  const p = url.pathname, method = a.method, client = String(a.client), session = cookieIn(a.cookie, COOKIE);
  const inv = p.match(/^\/inv\/([\w-]{1,100})$/);
  if (p === "/sign-out" && method === "POST") { endSession(session); return json(200, { ok: true }, null, [cookie(COOKIE, "", 0)]); }
  // (The address this device had access as: what it may ask a code for. An address nothing is shared with has none.)
  const known = deviceEmail(cookieIn(a.cookie, DEVICE_COOKIE));
  const device = (email: string) => cookie(DEVICE_COOKIE, rememberDevice(email), DEVICE_MS);
  const signedIn = (email: string) => [cookie(COOKIE, startSession(email).key, SESSION_MS), ...(known === email ? [] : [device(email)])];
  if (inv && method === "POST") {
    // (A link that's ours always works: it can't be guessed, so other people's wrong tries don't hold it up.)
    const hit = redeemInvite(inv[1]), share = hit && shareOf(hit.shareId);
    if (share) return json(200, { ok: true }, share.email, signedIn(share.email));
    if (!mayTry(client)) return json(429, { error: "Too many tries. Wait a minute." });
    failTry(client);
    return json(403, { error: "This link isn't valid (any more). Ask for a new one." });
  }
  // Signing in again with a code, mailed to the address this device had access as. A device that never had any is refused
  // before anything is read or counted: no stranger can find out who's shared with, have mails sent, or use up a guest's
  // codes.
  if (p === "/api/known" && method === "GET") return json(200, { email: known });
  if ((p === "/request-code" || p === "/verify-code") && method === "POST") {
    if (!known || !sharesWithEmail(known).length) return json(403, { error: "Open the invite link you were sent, or ask for a new one." });
    if (p === "/request-code") {
      const L = LIMITS;
      if (!take(`codec:${client}`, L.codesPerClientHour.max, L.codesPerClientHour.ms) || !take(`code:${known}`, L.codesPerAddressMinute.max, L.codesPerAddressMinute.ms)
        || !take(`codeh:${known}`, L.codesPerAddressHour.max, L.codesPerAddressHour.ms) || !take("code:*", L.codesOverallHour.max, L.codesOverallHour.ms)) return json(429, { error: "A code was asked for just now. Wait a minute, then ask again." });
      void deliverMail({ to: known, subject: "Your Archmarshal Drive code", text: `Your code to open the folder shared with you on Archmarshal is ${issueCode(known)}. It works for ten minutes, once.` });
      return json(200, { ok: true });
    }
    if (a.code === undefined) return { do: "code" };
    if (!mayTry(client)) return json(429, { error: "Too many tries. Wait a minute." });
    if (!checkCode(known, String(a.code))) { failTry(client); return json(403, { error: "That code isn't valid (any more). Ask for a new one." }); }
    return json(200, { ok: true }, known, signedIn(known));
  }
  const g = guestOf(session), ok = !!g && g.shares.length > 0;
  if (p === "/api/theme" && method === "GET") { const theme = guestTheme(ok); return theme ? json(200, { theme }) : json(404, { error: "No theme." }); }
  // The rest needs a signed-in guest with something shared with them.
  if (!g || !ok) return json(401, { error: "Sign in with your invite link or a code." });
  say(g.email);
  if (p === "/api/me" && method === "GET") return json(200, { email: g.email }, g.email, known === g.email ? undefined : [device(g.email)]);
  const wall = p.match(/^\/api\/wallpaper\/(dark|light)\.(jpe?g|png|webp|gif)$/);
  if (wall && method === "GET") {
    const bytes = await fsp.readFile(path.join(DATA, `wallpaper-${wall[1]}.${wall[2]}`)).catch(() => { throw no(404, "That file isn't there."); });
    return { do: "bytes", bytes, type: wall[2].startsWith("jp") ? "image/jpeg" : `image/${wall[2]}`, keep: 300, who: g.email };
  }
  if (p.startsWith("/api/drive/")) return drive(g, p.slice("/api/drive".length), url, method);
  return json(404, { error: "Not found." }, g.email);
}

async function drive(g: Guest, route: string, url: URL, method: string): Promise<Reply> {
  const qp = url.searchParams, who = g.email, good = (body: unknown) => json(200, body, who);
  if (route === "/state" && method === "GET") {
    const live = g.shares.flatMap((s) => { try { const at = placeIn(g, s, ""); return [{ s, name: at.file || path.basename(at.full) || s.rel || "Shared" }]; } catch { return []; } });
    return good({ drives: live.filter(({ s }) => !live.some((o) => containedIn(s, o.s))).map(({ s, name }) => ({ id: s.id, name, path: "", color: "" })), pinned: [] });
  }
  const s = shareIn(g, url);
  if (!s) return json(404, { error: "That isn't shared with you." }, who);
  try { touchShare(s.id); } catch (e) { console.error("[share]", (e as Error).message); } // (When they last came: not worth a refusal.)
  if ((route === "/list" || route === "/children") && method === "GET") {
    const at = folderIn(g, s, qp.get("dir") || ""), folders = route === "/children", q = folders ? "" : qp.get("q") || "";
    if (at.file) {
      // (A share of one file: that file, and nothing of what lies beside it.)
      const e = at.rel || folders || !at.file.toLowerCase().includes(q.toLowerCase()) ? null : await entryOf(at.folder, at.file);
      return good(folders ? { children: [] } : { entries: e ? [e] : [], upload: false });
    }
    return { do: "list", folder: at.folder, rel: at.rel, q, folders, upload: !folders && mayUpload(g, s.drive, at.root, at.at) && !refusedFolder(at.inside), who };
  }
  if ((route === "/file" || route === "/thumb" || route === "/preview") && (method === "GET" || method === "HEAD")) {
    const at = placeIn(g, s, qp.get("path") || "");
    if (!at.rel) throw no(400, "That isn't a file.");
    const st = await fsp.stat(at.full).catch(() => null);
    if (!st?.isFile()) throw no(404, "That file isn't there.");
    if (route === "/preview") return { do: "preview", full: at.full, who };
    if (route === "/thumb") {
      const hit = await work(() => thumbnail(at.folder, path.join(DATA, "drive-thumbs"), at.rel, qp.get("full") === "1", "guests"));
      if (!hit) throw no(404, "No thumbnail.");
      return { do: "bytes", bytes: await fsp.readFile(hit), type: "image/jpeg", keep: 604800, who };
    }
    return { do: "file", full: at.full, download: !!qp.get("download"), who };
  }
  if (route === "/folder-colours" && method === "GET") {
    // (The owner's folder colours, at the guest's paths: those under the share's folder.)
    const top = placeIn(g, s, ""), out: Record<string, string> = {};
    for (const [k, v] of Object.entries(folderColours(s.drive))) {
      const r = top.file ? "" : top.at ? (k.startsWith(`${top.at}/`) ? k.slice(top.at.length + 1) : "") : k;
      if (r && !hidden(g, s.drive, top.root, k)) out[r] = v;
    }
    return good({ colours: out });
  }
  if (route === "/notes" && method === "GET") {
    const at = placeIn(g, s, qp.get("rel") || "");
    if (!fs.existsSync(at.full)) throw no(404, GONE);
    return good(getNote(s.drive, at.at));
  }
  if (route === "/activity" && method === "GET") return good({ events: [], lastOpened: 0 });
  if (route === "/opened" && method === "POST") return good({ ok: true });
  return json(403, { error: "Guests can't change the folder." }, who);
}

/** Where an upload goes, if its guest may add files there. */
function uploadTo(a: Ask) {
  const url = urlOf(a), g = guestOf(cookieIn(a.cookie, COOKIE));
  if (!g || !g.shares.length) throw no(401, "Sign in with your invite link or a code.");
  try {
    const s = shareIn(g, url);
    if (!s) throw no(404, "That isn't shared with you.");
    const at = folderIn(g, s, url.searchParams.get("dir") || "");
    if (at.file || !mayUpload(g, s.drive, at.root, at.at)) throw no(403, "You can only look here, not upload.");
    if (refusedFolder(at.inside)) throw no(403, "Files can't be added to this folder.");
    return { who: g.email, s, at, name: url.searchParams.get("name") || "" };
  } catch (e) { throw Object.assign(e as Error, { who: g.email }); }
}

/** The desk itself, for one front (its process): its uploads end with it (gone). */
export function openDesk(): Desk & { gone(): Promise<void> } {
  const from = {}, where = new Map<string, { drive: string; rel: string; who: string }>();
  return {
    async ask(a) {
      let who: string | null = null;
      try { return await answer(a, urlOf(a), (x) => { who = x; }); } catch (e) { return refusal(e, who); }
    },
    async kept(a, entries) {
      const url = urlOf(a), g = guestOf(cookieIn(a.cookie, COOKIE)), s = g && shareIn(g, url);
      if (!g || !s) throw no(404, "That isn't shared with you.");
      return kept(g, s, folderIn(g, s, url.searchParams.get("dir") || ""), entries);
    },
    async begin(a, length) {
      let who: string | null = null;
      try {
        const to = uploadTo(a);
        who = to.who;
        const still = () => { try { return uploadTo(a).at.full === to.at.full; } catch { return false; } };
        const id = await beginUpload(to.at.full, to.name, length, who, still, from);
        where.set(id, { drive: to.s.drive, rel: to.at.at, who });
        return { id, who };
      } catch (e) { return { refused: refusal(e, who ?? (e as { who?: string }).who ?? null) }; }
    },
    // (Only its own uploads: the ids of another front's mean nothing here.)
    async piece(id, bytes) { if (!where.has(id)) throw no(400, "The upload stopped half-way."); await addToUpload(id, bytes); },
    async end(id) {
      const to = where.get(id);
      where.delete(id);
      if (!to) return refusal(no(400, "The upload stopped half-way."));
      try {
        const out = await endUpload(id);
        recordActivity({ drive: to.drive, rel: to.rel ? `${to.rel}/${out.name}` : out.name, who: `guest:${to.who}`, what: "upload" });
        return json(200, out, to.who);
      } catch (e) { return refusal(e, to.who); }
    },
    async drop(id) { if (where.delete(id)) await dropUpload(id); },
    log(who, method, address, status) { try { logAccess(who, method, new URL(address, "http://share"), status); } catch { /* the log never breaks a request */ } },
    base: baseFor,
    gone: () => { where.clear(); return dropUploads(from); },
  };
}
