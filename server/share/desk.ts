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
//   POST   /api/drive/delete { items } · /rename { dir, from, to } · /move { from, items, to } · /mkdir { dir, name }
//          where the share or an override grants that (edits.ts)
//
//   GET    /api/applinks · POST /api/applinks { drive, dir, label?, role? } · DELETE /api/applinks/:id   the guest's own links for apps
//
// A link for apps (applinks.ts) is a second kind of credential: `Authorization: Bearer <token>` (Ask.bearer), and then the
// cookies are never looked at. It reaches state, list (with each file's `etag`), children, file (with an ETag), thumb,
// preview, meta and upload only, and PUT file: a new version of a .json file, where it may upload and delete; as the guest it was
// made by (or the owner's share of its folder), under its folder: `/state` answers one drive (the link's id) whose top
// is that folder. A wrong token counts as a failed try, like a wrong invite.
//
// The shares and overrides are read fresh from the store for every question: a share taken away fails on the very next
// request. Errors say nothing of this computer (its paths, its user).
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { DATA } from "../store";
import { recordActivity } from "../drive/activity";
import { folderColours } from "../drive/folder-colours";
import { getNote } from "../drive/notes";
import { PathError, resolveDir, uniqueName } from "../drive/safe";
import { entryOf, TRASH, trashOne } from "../drive/files";
import { askedEtag, etagAt, etagOf } from "./etag";
import { thumbnail } from "../drive/thumb";
import {
  appVisitor,
  folderIn,
  GONE,
  guestOf,
  hidden,
  inLink,
  kept,
  mayDo,
  mayIn,
  mayUpload,
  placeIn,
  type AppVisitor,
  type Guest,
} from "./access";
import { addLink, listLinks, revokeLink, touchLink } from "./applinks";
import { editAsked, guestEdit, inLine } from "./edits";
import { GUEST_EDIT_ROUTES, type GuestMay } from "../../shared/drive-share";
import { gate, LIMITS, take } from "./limits";
import { logAccess } from "./log";
import { appLinkUrl, baseFor, deliverMail } from "./mail";
import { guestTheme } from "./page";
import { sharingState } from "./state";
import { containedIn, fidOf, shareOf, sharesWithEmail, touchShare } from "./store";
import {
  checkCode,
  COOKIE,
  cookieIn,
  deviceEmail,
  DEVICE_COOKIE,
  DEVICE_MS,
  endSession,
  failTry,
  issueCode,
  mayTry,
  redeemInvite,
  rememberDevice,
  SESSION_MS,
  startSession,
} from "./tokens";
import { refusedFolder, refusedName } from "./upload-names";
import { addToUpload, beginUpload, dropUpload, dropUploads, endUpload } from "./uploads";

/** A visitor's request, as the front hands it over. `address`: path and query. `code`: what they typed (asked for).
 *  `body`: the JSON they sent, for the changes (GUEST_EDIT_ROUTES). */
export interface Ask {
  method: string;
  address: string;
  cookie: string;
  client: string;
  code?: string;
  body?: unknown;
  /** A link for apps' token (applinks.ts), from `Authorization: Bearer`; "" for a header that isn't one. When it's there,
   *  the cookies are never looked at: the two are never mixed. */
  bearer?: string;
  /** PUT /api/drive/file's If-Match: the version a program changed (etag.ts). */
  ifMatch?: string;
}
/** What the front answers with: this JSON; a file it may read; its preview; these bytes; a folder's list (what kept()
 *  leaves of it); or nothing yet, the code they typed is wanted, or (`body`) what a change they may ask for is about. */
export type Reply =
  | { do: "json"; status: number; body: unknown; cookies?: string[]; who?: string | null }
  | { do: "file"; full: string; download: boolean; who: string }
  | { do: "preview"; full: string; who: string }
  | { do: "bytes"; bytes: Uint8Array; type: string; keep: number; who: string }
  | {
      do: "list";
      folder: string;
      rel: string;
      q: string;
      folders: boolean;
      upload: boolean;
      may: GuestMay;
      who: string;
      etags?: boolean;
    }
  | { do: "code" }
  | { do: "body"; who: string };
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
const json = (status: number, body: unknown, who: string | null = null, cookies?: string[]): Reply => ({
  do: "json",
  status,
  body,
  who,
  ...(cookies ? { cookies } : {}),
});
/** (Only what was written for a guest to read is said: anything else could name this computer's folders.) */
function refusal(e: unknown, who: string | null = null): Reply {
  if ((e as { damaged?: true }).damaged)
    return json(503, { error: "Nothing can be opened right now. Try again later." }, who);
  const status = e instanceof PathError ? 400 : (e as { status?: number }).status || 500;
  if (status === 500) console.error("[share]", e);
  return json(status, { error: status === 500 ? "Something went wrong." : (e as Error).message }, who);
}

const cookie = (name: string, value: string, ms: number) =>
  `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${ms / 1000}`;
const urlOf = (a: Ask) => new URL(String(a.address), "http://share");
/** The share a request names, if it's theirs. */
const shareIn = (g: Guest, url: URL) => g.shares.find((x) => x.id === (url.searchParams.get("drive") || ""));
/** Thumbnails being made: two at once for all guests together, the rest wait. */
const work = gate(2, 300);

async function answer(a: Ask, url: URL, say: (who: string) => void): Promise<Reply> {
  const p = url.pathname,
    method = a.method,
    client = String(a.client),
    session = cookieIn(a.cookie, COOKIE);
  // A link for apps: only Drive's reading routes and uploads, as the guest (or the owner's share) it stands for, under
  // its folder. A wrong one counts as a failed try, like a wrong invite link; a right one works whatever others tried.
  if (a.bearer !== undefined) {
    const app = appVisitor(String(a.bearer));
    if (!app) {
      if (!mayTry(client)) return json(429, { error: "Too many tries. Wait a minute." });
      failTry(client);
      return json(401, { error: "This link for apps isn't valid (any more). Ask for a new one." });
    }
    say(app.who);
    if (p.startsWith("/api/drive/")) return drive(app.g, p.slice("/api/drive".length), url, method, a.body, app);
    return json(404, { error: "Not found." }, app.who);
  }
  const inv = p.match(/^\/inv\/([\w-]{1,100})$/);
  if (p === "/sign-out" && method === "POST") {
    endSession(session);
    return json(200, { ok: true }, null, [cookie(COOKIE, "", 0)]);
  }
  // (The address this device had access as: what it may ask a code for. An address nothing is shared with has none.)
  const known = deviceEmail(cookieIn(a.cookie, DEVICE_COOKIE));
  const device = (email: string) => cookie(DEVICE_COOKIE, rememberDevice(email), DEVICE_MS);
  const signedIn = (email: string) => [
    cookie(COOKIE, startSession(email).key, SESSION_MS),
    ...(known === email ? [] : [device(email)]),
  ];
  if (inv && method === "POST") {
    // (A link that's ours always works: it can't be guessed, so other people's wrong tries don't hold it up.)
    const hit = redeemInvite(inv[1]),
      share = hit && shareOf(hit.shareId);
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
    if (!known || !sharesWithEmail(known).length)
      return json(403, { error: "Open the invite link you were sent, or ask for a new one." });
    if (p === "/request-code") {
      const L = LIMITS;
      if (
        !take(`codec:${client}`, L.codesPerClientHour.max, L.codesPerClientHour.ms) ||
        !take(`code:${known}`, L.codesPerAddressMinute.max, L.codesPerAddressMinute.ms) ||
        !take(`codeh:${known}`, L.codesPerAddressHour.max, L.codesPerAddressHour.ms) ||
        !take("code:*", L.codesOverallHour.max, L.codesOverallHour.ms)
      )
        return json(429, { error: "A code was asked for just now. Wait a minute, then ask again." });
      void deliverMail({
        to: known,
        subject: "Your Archmarshal Drive code",
        text: `Your code to open the folder shared with you on Archmarshal is ${issueCode(known)}. It works for ten minutes, once.`,
      });
      return json(200, { ok: true });
    }
    if (a.code === undefined) return { do: "code" };
    if (!mayTry(client)) return json(429, { error: "Too many tries. Wait a minute." });
    if (!checkCode(known, String(a.code))) {
      failTry(client);
      return json(403, { error: "That code isn't valid (any more). Ask for a new one." });
    }
    return json(200, { ok: true }, known, signedIn(known));
  }
  const g = guestOf(session),
    ok = !!g && g.shares.length > 0;
  if (p === "/api/theme" && method === "GET") {
    const theme = guestTheme(ok);
    return theme ? json(200, { theme }) : json(404, { error: "No theme." });
  }
  // The rest needs a signed-in guest with something shared with them.
  if (!g || !ok) return json(401, { error: "Sign in with your invite link or a code." });
  say(g.email);
  if (p === "/api/me" && method === "GET")
    return json(200, { email: g.email }, g.email, known === g.email ? undefined : [device(g.email)]);
  const wall = p.match(/^\/api\/wallpaper\/(dark|light)\.(jpe?g|png|webp|gif)$/);
  if (wall && method === "GET") {
    const bytes = await fsp.readFile(path.join(DATA, `wallpaper-${wall[1]}.${wall[2]}`)).catch(() => {
      throw no(404, "That file isn't there.");
    });
    return {
      do: "bytes",
      bytes,
      type: wall[2].startsWith("jp") ? "image/jpeg" : `image/${wall[2]}`,
      keep: 300,
      who: g.email,
    };
  }
  if (p.startsWith("/api/drive/")) return drive(g, p.slice("/api/drive".length), url, method, a.body);
  if (p === "/api/applinks" || p.startsWith("/api/applinks/")) return appLinks(g, p, method, a.body);
  return json(404, { error: "Not found." }, g.email);
}

const NOTHING: GuestMay = { upload: false, delete: false, rename: false, move: false, mkdir: false };
/** What a link for apps may ask: reading and uploads (upload goes by begin()), nothing that changes the folder. */
const APP_ROUTES = new Set(["/state", "/list", "/children", "/file", "/thumb", "/preview", "/meta"]);
/** A trip file a link for apps may replace (PUT /api/drive/file): at most this large. */
export const UPDATE_MAX = 25 * 1024 * 1024;
/** The share a request names: one of the guest's, or a link's own (by the link's id, the one drive it shows). */
const pick = (g: Guest, app: AppVisitor | null, url: URL) =>
  app ? (url.searchParams.get("drive") === app.link.id ? app.share : undefined) : shareIn(g, url);

async function drive(
  g: Guest,
  route: string,
  url: URL,
  method: string,
  body: unknown,
  app: AppVisitor | null = null,
): Promise<Reply> {
  const qp = url.searchParams,
    who = app ? app.who : g.email,
    good = (body: unknown) => json(200, body, who);
  const rel = (k: string) => (app ? inLink(app, qp.get(k)) : qp.get(k) || "");
  if (app && !APP_ROUTES.has(route)) return json(403, { error: "A link for apps can only read and upload." }, who);
  if (app && route === "/state" && method === "GET") {
    // (One drive: the link's folder as its top.)
    const at = folderIn(g, app.share, inLink(app, ""));
    return good({
      drives: [{ id: app.link.id, name: path.basename(at.full) || "Shared", path: "", color: "" }],
      pinned: [],
    });
  }
  if (route === "/state" && method === "GET") {
    const live = g.shares.flatMap((s) => {
      try {
        const at = placeIn(g, s, "");
        return [{ s, name: at.file || path.basename(at.full) || s.rel || "Shared" }];
      } catch {
        return [];
      }
    });
    return good({
      drives: live
        .filter(({ s }) => !live.some((o) => containedIn(s, o.s)))
        .map(({ s, name }) => ({ id: s.id, name, path: "", color: "" })),
      pinned: [],
    });
  }
  const s = pick(g, app, url);
  if (!s) return json(404, { error: "That isn't shared with you." }, who);
  try {
    if (app) touchLink(app.link.id);
    else touchShare(s.id);
  } catch (e) {
    console.error("[share]", (e as Error).message);
  } // (When they last came: not worth a refusal.)
  if ((route === "/list" || route === "/children") && method === "GET") {
    const at = folderIn(g, s, rel("dir")),
      folders = route === "/children",
      q = folders ? "" : qp.get("q") || "";
    if (at.file) {
      // (A share of one file: that file, and nothing of what lies beside it.)
      const e =
        at.rel || folders || !at.file.toLowerCase().includes(q.toLowerCase())
          ? null
          : await entryOf(at.folder, at.file);
      return good(folders ? { children: [] } : { entries: e ? [e] : [], upload: false, may: NOTHING });
    }
    const all = folders ? NOTHING : mayIn(g, s, at, refusedFolder(at.inside)),
      may = app ? { ...NOTHING, upload: all.upload } : all;
    return {
      do: "list",
      folder: at.folder,
      rel: at.rel,
      q,
      folders,
      upload: may.upload,
      may,
      who,
      ...(app ? { etags: true } : {}),
    };
  }
  if ((route === "/file" || route === "/thumb" || route === "/preview") && (method === "GET" || method === "HEAD")) {
    const at = placeIn(g, s, rel("path"));
    if (!at.rel || (app && at.rel === inLink(app, ""))) throw no(400, "That isn't a file.");
    const st = await fsp.stat(at.full).catch(() => null);
    if (!st?.isFile()) throw no(404, "That file isn't there.");
    if (route === "/preview") return { do: "preview", full: at.full, who };
    if (route === "/thumb") {
      const hit = await work(() =>
        thumbnail(at.folder, path.join(DATA, "drive-thumbs"), at.rel, qp.get("full") === "1", "guests"),
      );
      if (!hit) throw no(404, "No thumbnail.");
      return { do: "bytes", bytes: await fsp.readFile(hit), type: "image/jpeg", keep: 604800, who };
    }
    return { do: "file", full: at.full, download: !!qp.get("download"), who };
  }
  if (route === "/meta" && method === "GET") {
    // (A file's version without reading it: whether a program's copy is still the one on the disk.)
    const at = placeIn(g, s, rel("path"));
    if (!at.rel || (app && at.rel === inLink(app, ""))) throw no(400, "That isn't a file.");
    const st = await fsp.stat(at.full, { bigint: true }).catch(() => null);
    if (!st?.isFile()) throw no(404, "That file isn't there.");
    return good({ name: path.basename(at.full), size: Number(st.size), mtime: Number(st.mtimeMs), etag: etagOf(st) });
  }
  if (route === "/folder-colours" && method === "GET") {
    // (The owner's folder colours, at the guest's paths: those under the share's folder.)
    const top = placeIn(g, s, ""),
      out: Record<string, string> = {};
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
  if (method === "POST" && GUEST_EDIT_ROUTES.includes(`/api/drive${route}`)) {
    // (Asked first without what it's about: the front reads that only once this guest may ask for it at all.)
    if (body === undefined) {
      editAsked(g, s, route);
      return { do: "body", who };
    }
    return good(await guestEdit(g, s, route, body));
  }
  return json(403, { error: "Guests can't change the folder." }, who);
}

/** Where an upload goes, if its guest may add files there. `first`: the upload's beginning, where a wrong link for apps
 *  counts as a failed try, as in answer() (not the checks while it goes on: a link revoked meanwhile isn't a guess). */
function uploadTo(a: Ask, first = false) {
  const url = urlOf(a),
    { g, app } = visitorOf(a);
  if (a.bearer !== undefined && !app && first) {
    const client = String(a.client);
    if (!mayTry(client)) throw no(429, "Too many tries. Wait a minute.");
    failTry(client);
  }
  if (!g || !g.shares.length)
    throw no(
      401,
      a.bearer !== undefined
        ? "This link for apps isn't valid (any more). Ask for a new one."
        : "Sign in with your invite link or a code.",
    );
  const who = app ? app.who : g.email;
  try {
    const s = pick(g, app, url);
    if (!s) throw no(404, "That isn't shared with you.");
    const at = folderIn(g, s, app ? inLink(app, url.searchParams.get("dir")) : url.searchParams.get("dir") || "");
    if (at.file || !mayUpload(g, s.drive, at.root, at.at)) throw no(403, "You can only look here, not upload.");
    if (refusedFolder(at.inside)) throw no(403, "Files can't be added to this folder.");
    return {
      who,
      quota: app ? app.quota : g.email,
      actor: app ? app.who : `guest:${g.email}`,
      s,
      at,
      name: url.searchParams.get("name") || "",
    };
  } catch (e) {
    throw Object.assign(e as Error, { who });
  }
}

/** Where a new version of a file goes (PUT /api/drive/file), if this link for apps may put it there: only a link, only a
 *  .json file that's there and isn't kept from it, only where it may add files AND delete (a new version takes the old
 *  one's place, so it needs both rights; the old one goes to the drive's trash). */
function updateTo(a: Ask, first = false) {
  const url = urlOf(a),
    { g, app } = visitorOf(a);
  if (a.bearer !== undefined && !app && first) {
    const client = String(a.client);
    if (!mayTry(client)) throw no(429, "Too many tries. Wait a minute.");
    failTry(client);
  }
  if (a.bearer !== undefined && (!g || !app))
    throw no(401, "This link for apps isn't valid (any more). Ask for a new one.");
  if (!g || !app) throw no(403, "Only a link for apps saves new versions of files.");
  const who = app.who;
  try {
    const s = pick(g, app, url);
    if (!s) throw no(404, "That isn't shared with you.");
    const at = placeIn(g, s, inLink(app, url.searchParams.get("path")));
    if (at.file || !at.inside || at.rel === inLink(app, "")) throw no(400, "That isn't a file.");
    let st: fs.Stats | null = null;
    try {
      st = fs.lstatSync(at.full);
    } catch {
      /* not there */
    }
    if (!st?.isFile()) throw no(404, "That file isn't there.");
    const name = path.basename(at.full);
    if (!/\.json$/i.test(name) || refusedName(name)) throw no(403, "Only .json files can be saved anew from here.");
    if (refusedFolder(at.inside.split("/").slice(0, -1).join("/")))
      throw no(403, "Nothing in this folder can be changed from here.");
    if (!mayUpload(g, s.drive, at.root, at.at) || !mayDo(g, "delete", s.drive, at.root, at.at))
      throw no(403, "This link may not replace files here.");
    return { who, quota: app.quota, actor: app.who, s, at, name };
  } catch (e) {
    throw Object.assign(e as Error, { who });
  }
}

/** Who a request is: the link for apps it carries (its cookies then ignored), else the guest its session signs in. */
function visitorOf(a: Ask): { g: Guest | null; app: AppVisitor | null } {
  if (a.bearer !== undefined) {
    const app = appVisitor(String(a.bearer));
    return { g: app?.g ?? null, app };
  }
  return { g: guestOf(cookieIn(a.cookie, COOKIE)), app: null };
}

/** A signed-in guest's own links for apps (never through a link: a link makes no links).
 *    GET    /api/applinks                     → { links }   theirs, each with its folder's name
 *    POST   /api/applinks { drive, dir, label?, role? } → { link, applink }   a link to one folder of theirs, which they reach
 *                                               now; `role` "view": it only looks, whatever they may do themselves
 *    DELETE /api/applinks/:id                 → { ok }      revoked */
async function appLinks(g: Guest, p: string, method: string, body: unknown): Promise<Reply> {
  const who = g.email,
    b = (body || {}) as { drive?: unknown; dir?: unknown; label?: unknown; role?: unknown };
  if (p === "/api/applinks" && method === "GET") {
    // (Its folder's name as the POST gave it, the share's own folder's too; "" only when the share or the folder is gone.)
    const nameOf = (share: string, rel: string) => {
      const s = g.shares.find((x) => x.id === share);
      if (!s) return "";
      try {
        return path.basename(placeIn(g, s, rel).full);
      } catch {
        return "";
      }
    };
    return json(200, { links: listLinks(who).map((l) => ({ ...l, name: nameOf(l.share || "", l.rel) })) }, who);
  }
  if (p === "/api/applinks" && method === "POST") {
    if (body === undefined) return { do: "body", who }; // (Signed in: now the front may read what they sent.)
    if (b.role !== undefined && b.role !== "view")
      throw no(400, 'A link for apps does what you may do, or only looks ("view").');
    const s = g.shares.find((x) => x.id === String(b.drive || ""));
    if (!s) throw no(404, "That isn't shared with you.");
    const at = folderIn(g, s, String(b.dir ?? ""));
    if (at.file) throw no(400, "A link for apps is for a folder.");
    const url = appLinkUrl("");
    if (!url) throw no(409, "This folder isn't reachable over the internet right now.");
    // (Held to this very folder, by its number on the disk: access.ts's inLink.)
    const fid = at.inside ? fidOf(at.full) : "";
    if (at.inside && !fid) throw no(409, "That folder can't have a link for apps.");
    const made = addLink({
      by: who,
      share: s.id,
      rel: at.inside,
      ...(fid ? { fid } : {}),
      ...(b.role === "view" ? { role: "view" as const } : {}),
      label: b.label,
    });
    return json(200, { link: appLinkUrl(made.token), applink: { ...made.link, name: path.basename(at.full) } }, who);
  }
  const one = p.match(/^\/api\/applinks\/([\w-]{1,40})$/);
  if (one && method === "DELETE") {
    if (!revokeLink(one[1], who)) throw no(404, "That link isn't here (any more).");
    return json(200, { ok: true }, who);
  }
  return json(404, { error: "Not found." }, who);
}

/** The desk itself, for one front (its process): its uploads end with it (gone). */
export function openDesk(): Desk & { gone(): Promise<void> } {
  const from = {},
    where = new Map<
      string,
      {
        drive: string;
        rel: string;
        who: string;
        actor: string;
        dir: string;
        update?: { full: string; tmp: string; asked: string; root: string; at: string; still: () => boolean };
      }
    >();
  return {
    async ask(a) {
      let who: string | null = null;
      try {
        return await answer(a, urlOf(a), (x) => {
          who = x;
        });
      } catch (e) {
        return refusal(e, who);
      }
    },
    async kept(a, entries) {
      const url = urlOf(a),
        { g, app } = visitorOf(a),
        s = g && pick(g, app, url);
      if (!g || !s) throw no(404, "That isn't shared with you.");
      return kept(
        g,
        s,
        folderIn(g, s, app ? inLink(app, url.searchParams.get("dir")) : url.searchParams.get("dir") || ""),
        entries,
      );
    },
    async begin(a, length) {
      let who: string | null = null;
      try {
        if (a.method === "PUT") {
          // A new version of a file: written beside the drive's trash (which no guest sees, on the same disk), then put in
          // the old one's place at the end, the old one going to the trash. Refused unless it's the version they read.
          const to = updateTo(a, true);
          who = to.who;
          const asked = askedEtag(a.ifMatch);
          if (!asked) throw no(428, "Say which version you changed (If-Match).");
          if (etagAt(to.at.full) !== asked) throw no(412, "The file was changed since you read it. Read it again.");
          const bin = path.join(resolveDir(to.at.root, ""), TRASH);
          await fsp.mkdir(bin, { recursive: true });
          const tmp = path.join(bin, `.saving-${crypto.randomUUID()}.json`);
          const still = () => {
            try {
              return updateTo(a).at.full === to.at.full;
            } catch {
              return false;
            }
          };
          const id = await beginUpload(path.dirname(to.at.full), to.name, length, to.quota, still, from, {
            into: tmp,
            max: UPDATE_MAX,
          });
          where.set(id, {
            drive: to.s.drive,
            rel: to.at.at,
            who,
            actor: to.actor,
            dir: path.dirname(to.at.full),
            update: { full: to.at.full, tmp, asked, root: to.at.root, at: to.at.at, still },
          });
          return { id, who };
        }
        const to = uploadTo(a, true);
        who = to.who;
        const still = () => {
          try {
            return uploadTo(a).at.full === to.at.full;
          } catch {
            return false;
          }
        };
        const id = await beginUpload(to.at.full, to.name, length, to.quota, still, from);
        where.set(id, { drive: to.s.drive, rel: to.at.at, who, actor: to.actor, dir: to.at.full });
        return { id, who };
      } catch (e) {
        return { refused: refusal(e, who ?? (e as { who?: string }).who ?? null) };
      }
    },
    // (Only its own uploads: the ids of another front's mean nothing here.)
    async piece(id, bytes) {
      if (!where.has(id)) throw no(400, "The upload stopped half-way.");
      await addToUpload(id, bytes);
    },
    async end(id) {
      const to = where.get(id);
      where.delete(id);
      if (!to) return refusal(no(400, "The upload stopped half-way."));
      if (to.update) {
        const u = to.update;
        try {
          await endUpload(id); // (Whole, still theirs to change, marked as come from the internet.)
          return await inLine(async () => {
            // (Asked again: what was taken away while this waited for its turn is gone.)
            if (sharingState().paused || !u.still()) throw no(403, "This link may not replace files here.");
            if (etagAt(u.full) !== u.asked) throw no(412, "The file was changed since you read it. Read it again.");
            const old = await trashOne(u.root, u.at);
            // (Never over another file: one that took the name meanwhile keeps it, and this version gets a free one.)
            let full = u.full;
            try {
              try {
                await fsp.link(u.tmp, full);
              } catch (e) {
                // (Its other name, in the trash, goes below.)
                if (
                  !["EEXIST", "EPERM", "ENOTSUP", "EXDEV", "EINVAL", "ENOSYS"].includes(
                    (e as NodeJS.ErrnoException).code || "",
                  )
                )
                  throw e;
                if (fs.existsSync(full))
                  full = path.join(path.dirname(u.full), uniqueName(path.dirname(u.full), path.basename(u.full)));
                await fsp.rename(u.tmp, full);
              }
            } catch (e) {
              // (It can't be put there, a program holds it or the disk is full: the old one goes back, so there's always one.)
              if (!fs.existsSync(u.full))
                await fsp.rename(old, u.full).catch((x) => console.error("[share]", (x as Error).message));
              throw e;
            }
            const st = fs.statSync(full, { bigint: true });
            const rel = [...u.at.split("/").slice(0, -1), path.basename(full)].join("/");
            recordActivity({ drive: to.drive, rel, who: to.actor, what: "update" });
            return json(
              200,
              { name: path.basename(full), size: Number(st.size), mtime: Number(st.mtimeMs), etag: etagOf(st) },
              to.who,
            );
          });
        } catch (e) {
          return refusal(e, to.who);
        } finally {
          await fsp.rm(u.tmp, { force: true }).catch(() => {});
        }
      }
      try {
        const out = await endUpload(id);
        recordActivity({
          drive: to.drive,
          rel: to.rel ? `${to.rel}/${out.name}` : out.name,
          who: to.actor,
          what: "upload",
        });
        return json(200, { ...out, etag: etagAt(path.join(to.dir, out.name)) }, to.who);
      } catch (e) {
        return refusal(e, to.who);
      }
    },
    async drop(id) {
      if (where.delete(id)) await dropUpload(id);
    },
    log(who, method, address, status) {
      try {
        logAccess(who, method, new URL(address, "http://share"), status);
      } catch {
        /* the log never breaks a request */
      }
    },
    base: baseFor,
    gone: () => {
      where.clear();
      return dropUploads(from);
    },
  };
}
