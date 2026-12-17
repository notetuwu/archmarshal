// Google, for Gmail: the person's own sign-in ID (a free OAuth client from the Google Cloud Console, as in the trip
// planner, whose way of doing this it follows) and the Gmail accounts connected with it: for the portal's own Mail
// (reading, organising, sending what the person writes), and read-only for the apps opened inside, which use these
// accounts instead of connecting their own (share.ts).
//
// Sign-in is Google's flow for desktop apps: the browser opens Google's page, and Google sends it back to a one-off
// server on this computer (127.0.0.1, a free port) with a code, which is swapped for a token. PKCE and a random
// `state` make sure only the sign-in started here is accepted.
//
// Safety: the tokens are kept in data/google.json and never go to the page. An embedded app's server gets a
// short-lived access token for one account when it asks (never the stored sign-in), and that token can only read.
// The permission asked for is Gmail's "modify": read, label, move to the bin, send. Nothing can be deleted for good.
// An email is only ever sent by sendMail, which only the Mail page's Send button reaches (and its Unsubscribe button,
// for a sender that asks to be written to for that: subscriptions.ts). The chat's mail_send has the page press Send
// for the email its window shows, and only after the person said yes to it (apps/mail.ts).
// (An account connected before Mail could send has the read-only permission, until it's connected again.)
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { DATA, readSettings } from "./store";

const FILE = path.join(DATA, "google.json");
const READ_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.modify";
/** Every file in Drive: what the trip planner's own sign-in asks for too (it syncs trips into folders other people
 *  share). Asked for only when ticked at connecting; here it's only ever handed on to the apps granted Drive. */
const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive";
/** Reading (not changing) the account's Google Cloud projects and their billing: what the trip planner's own sign-in
 *  asks for to show a Gemini key's exact limits. Asked for only when ticked; only ever handed on to the apps granted it. */
const CLOUD_SCOPES = [
  "https://www.googleapis.com/auth/cloud-platform.read-only",
  "https://www.googleapis.com/auth/cloud-billing.readonly",
];
const UA = "portal (local)";

interface Client {
  id: string;
  secret: string;
}
interface Account {
  email: string;
  refresh: string;
  expired?: boolean;
  /** Connected with the permission to organise and send. */ write?: boolean;
  /** Connected with Google Drive too. */ drive?: boolean;
  /** And with read-only Google Cloud access. */ cloud?: boolean;
}
interface Saved {
  client?: Client;
  gmail?: Account[];
  /** The account whose Drive the apps granted Drive use (else the first that has it). */ driveEmail?: string;
}

/** For tests only (MAIL_FAKE=1): a made-up mailbox in memory stands in for Gmail (tests/mail-fake.ts, loaded by its
 *  path only then), with one account connected; no sign-in is read, and nothing reaches Google. */
const FAKE = process.env.MAIL_FAKE === "1";
let fake: Promise<{
  FAKE_ACCOUNT: string;
  fakeGmail: (email: string, p: string, init: object) => Promise<any>;
}> | null = null;
const fakeMail = () =>
  (fake ||= import(/* @vite-ignore */ pathToFileURL(path.join(process.cwd(), "tests", "mail-fake.ts")).href));
const FAKE_ACCOUNTS: Account[] = [{ email: "you@example.com", refresh: "-", write: true }];

function read(): Saved {
  if (FAKE) return { client: { id: "fake", secret: "fake" }, gmail: FAKE_ACCOUNTS };
  try {
    return JSON.parse(fs.readFileSync(FILE, "utf8")) || {};
  } catch {
    return {};
  }
}
function write(s: Saved) {
  if (FAKE) return;
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(s, null, 2), { mode: 0o600 });
}
const client = () => {
  const c = read().client;
  return c?.id && c.secret ? c : null;
};
/** The sign-in ID with its secret, for the person to copy (Settings → Accounts): only ever sent when they press Copy. */
export const clientForCopy = () => client();
const accountsFull = () => (read().gmail || []).filter((a) => a?.email && typeof a.refresh === "string");
/** The connected Gmail accounts (never their tokens). */
export const gmailAccounts = () =>
  accountsFull().map((a) => ({
    email: a.email,
    ...(a.expired ? { expired: true } : {}),
    ...(a.write ? {} : { readOnly: true }),
    ...(a.drive ? { drive: true } : {}),
    ...(a.cloud ? { cloud: true } : {}),
  }));
/** The account whose Google Drive is lent to the apps granted Drive: the one picked, else the first connected with it. */
export function driveAccount(): string {
  const with_ = accountsFull()
    .filter((a) => a.drive && !a.expired)
    .map((a) => a.email);
  return with_.includes(read().driveEmail || "") ? read().driveEmail! : with_[0] || "";
}
/** The account whose Google Cloud projects are read for the apps granted that: the first connected with it. */
export const cloudAccount = (): string => accountsFull().find((a) => a.cloud && !a.expired)?.email || "";
export function setDriveAccount(email: string) {
  if (accountsFull().some((a) => a.email === email && a.drive)) write({ ...read(), driveEmail: email });
}

/** What was pasted: the ID and the secret, or the whole JSON file Google offers to download (in the first field). */
export function parseClient(idText: unknown, secretText: unknown): Client {
  let id = String(idText || "").trim(),
    secret = String(secretText || "").trim();
  if (id.startsWith("{")) {
    let json: any;
    try {
      json = JSON.parse(id);
    } catch {
      throw new Error("That file's text is incomplete. Paste all of it, or the client ID and secret on their own.");
    }
    if (json?.web) throw new Error('That\'s a "Web application" client. Create one of the type "Desktop app".');
    id = String(json?.installed?.client_id || "").trim();
    secret = String(json?.installed?.client_secret || "").trim();
  }
  if (/^AIza/.test(id) || /^AIza/.test(secret))
    throw new Error("That's an API key. Sign-in needs an OAuth client ID and secret (step 4 of the guide).");
  if (!/^[\w.-]{10,200}\.apps\.googleusercontent\.com$/.test(id))
    throw new Error('The client ID ends in ".apps.googleusercontent.com". Check what you pasted.');
  if (!/^[\w-]{10,200}$/.test(secret)) throw new Error("Paste the client secret too (it usually starts with GOCSPX-).");
  return { id, secret };
}

/** Saves the ID and secret (null removes them). Accounts connected with another ID are forgotten. */
export async function setClient(next: Client | null) {
  const s = read(),
    before = s.client?.id;
  if (next) s.client = next;
  else delete s.client;
  write(s);
  if (before !== next?.id) for (const a of gmailAccounts()) await gmailSignOut(a.email);
}

const tokens = new Map<string, { token: string; until: number }>();
/** Tokens that can only read, for the apps opened inside. */
const readTokens = new Map<string, { token: string; until: number }>();
let pending: { server: http.Server; timer: NodeJS.Timeout } | null = null;
let signInError = "";

/** For the page: whether a client is set (its ID shows on Google's page anyway; the secret stays here), the accounts,
 *  and how a sign-in that's under way is going. */
export const googleStatus = () => ({
  clientId: client()?.id || "",
  accounts: gmailAccounts(),
  signingIn: !!pending,
  signInError,
  mailToCloud: readSettings().mail.cloud,
  driveEmail: driveAccount(),
  cloudEmail: cloudAccount(),
  signatures: readSettings().mail.signatures,
});

function stopPending() {
  if (!pending) return;
  clearTimeout(pending.timer);
  pending.server.close();
  pending.server.closeAllConnections?.();
  pending = null;
}
const b64url = (b: Buffer) => b.toString("base64url");
const page = (title: string, text: string) => `<!doctype html><meta charset="utf-8"><title>${title}</title>
<body style="font:16px system-ui;padding:40px;max-width:520px;margin:auto;color:#222"><h2>${title}</h2><p>${text}</p></body>`;
const escHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

async function token(params: Record<string, string>) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": UA },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(30000),
  });
  return { ok: res.ok, json: (await res.json().catch(() => ({}))) as any };
}

/** Starts connecting a Google account (Gmail, and Drive when asked for): returns Google's page for the browser to open. */
export async function startGmailSignIn(withDrive = false, withCloud = false): Promise<string> {
  const c = client();
  if (!c) throw new Error("Add your Google client ID and secret first.");
  stopPending();
  signInError = "";
  const state = b64url(crypto.randomBytes(24)),
    verifier = b64url(crypto.randomBytes(48));
  const challenge = b64url(crypto.createHash("sha256").update(verifier).digest());
  const server = http.createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const redirect = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
  const brand = readSettings().theme.brand;

  server.on("request", async (req, res) => {
    const url = new URL(req.url || "/", redirect);
    if (url.pathname !== "/" || req.method !== "GET") {
      res.writeHead(404).end();
      return;
    }
    const answer = (status: number, title: string, text: string) => {
      res.writeHead(status, { "Content-Type": "text/html; charset=utf-8" });
      res.end(page(title, text));
    };
    // Only the answer to the sign-in started here counts.
    if (url.searchParams.get("state") !== state)
      return answer(400, "That didn't work", `This sign-in page is out of date. Start again from ${escHtml(brand)}.`);
    const done = (error = "") => {
      signInError = error;
      stopPending();
    };
    const err = url.searchParams.get("error");
    if (err) {
      answer(200, "Not connected", "Google didn't sign you in, so nothing changed. You can close this tab.");
      return done(err === "access_denied" ? "Signing in was cancelled." : `Google said: ${err}`);
    }
    try {
      const { ok, json } = await token({
        code: String(url.searchParams.get("code") || ""),
        client_id: c.id,
        client_secret: c.secret,
        redirect_uri: redirect,
        grant_type: "authorization_code",
        code_verifier: verifier,
      });
      if (!ok || !json.access_token)
        throw new Error(`Google refused the sign-in: ${json.error_description || json.error || "no token"}`);
      if (
        !String(json.scope || "")
          .split(" ")
          .includes(GMAIL_SCOPE)
      )
        throw new Error(
          "Gmail wasn't allowed (its box was unticked on Google's page). Connect again and leave every box ticked.",
        );
      if (!json.refresh_token) throw new Error("Google didn't let the app stay signed in. Connect again.");
      // Whose mailbox: the ID token, which came straight from Google just now.
      let email = "";
      try {
        email = String(
          JSON.parse(Buffer.from(String(json.id_token).split(".")[1], "base64url").toString("utf8")).email || "",
        );
      } catch {
        /* none */
      }
      if (!email) throw new Error("Google didn't say which account that is. Connect again.");
      tokens.set(email, { token: json.access_token, until: Date.now() + (Number(json.expires_in) || 3000) * 1000 });
      const s = read(),
        granted = String(json.scope || "").split(" "),
        drive = granted.includes(DRIVE_SCOPE),
        cloud = CLOUD_SCOPES.every((x) => granted.includes(x));
      for (const key of [...readTokens.keys()]) if (key.endsWith(`|${email}`)) readTokens.delete(key);
      write({
        ...s,
        gmail: [
          ...accountsFull().filter((a) => a.email !== email),
          {
            email,
            refresh: json.refresh_token,
            write: true,
            ...(drive ? { drive: true } : {}),
            ...(cloud ? { cloud: true } : {}),
          },
        ],
      });
      answer(
        200,
        "Connected",
        `${escHtml(brand)} can read and organise ${escHtml(email)}'s mail now, and send what you write${drive ? "; the apps you grant it can use this account's Google Drive" : withDrive ? " (Google Drive wasn't allowed: its box was unticked)" : ""}${cloud ? "; the apps you grant it can read this account's Google Cloud projects" : withCloud ? " (reading your Google Cloud projects wasn't allowed: its box was unticked)" : ""}. You can close this tab.`,
      );
      // Asked for and not given: said in Settings too, not only on Google's tab (which is easily closed unread).
      const missing = [
        withDrive && !drive ? "Google Drive" : "",
        withCloud && !cloud ? "its Google Cloud projects" : "",
      ].filter(Boolean);
      done(
        missing.length
          ? `${email} is connected, but without ${missing.join(" and ")}: on Google's page ${missing.length > 1 ? "those boxes were" : "that box was"} left unticked. Sign in again and tick every box there (“Select all”).`
          : "",
      );
    } catch (e) {
      answer(200, "That didn't work", escHtml((e as Error).message));
      done((e as Error).message);
    }
  });
  // Nobody finished within 10 minutes: stop waiting.
  pending = {
    server,
    timer: setTimeout(() => {
      if (pending?.server === server) {
        signInError = "Signing in took too long. Try again.";
        stopPending();
      }
    }, 10 * 60_000),
  };
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: c.id,
    redirect_uri: redirect,
    response_type: "code",
    scope: [
      "openid",
      "email",
      GMAIL_SCOPE,
      ...(withDrive ? [DRIVE_SCOPE] : []),
      ...(withCloud ? CLOUD_SCOPES : []),
    ].join(" "),
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    access_type: "offline",
    prompt: "select_account consent",
  })}`;
}

/** Forgets one Gmail account. */
export async function gmailSignOut(email: string) {
  const s = read(),
    a = accountsFull().find((x) => x.email === email);
  if (!a) return;
  tokens.delete(email);
  for (const key of [...readTokens.keys()]) if (key.endsWith(`|${email}`)) readTokens.delete(key);
  write({ ...s, gmail: accountsFull().filter((x) => x.email !== email) });
  // The sign-in is only forgotten here, not withdrawn at Google: withdrawing it there ends every sign-in of that
  // Google account made with the same client ID, and the trip planner (whose client this usually is) would lose its
  // own sign-in to Drive with it. The permission itself can be removed in the Google account (Security → third-party access).
}

export class SignedOut extends Error {}

/** A token for one connected account for the next while, for this server's own requests (the Mail page, the chat's
 *  mail tools): it can do whatever the account was connected for. With `only`, a token for an app's server, which
 *  can do just that one thing: "read" reads mail, "drive" uses Google Drive (and can't touch mail). */
export async function gmailToken(
  email: string,
  only?: "read" | "drive" | "cloud",
): Promise<{ token: string; until: number }> {
  const a = accountsFull().find((x) => x.email === email),
    c = client();
  if (!a || a.expired || !c)
    throw new SignedOut(
      a?.expired
        ? `Google signed ${email} out. Connect it again in Settings → Accounts.`
        : "Connect a Google account first (Settings → Accounts).",
    );
  if (only === "drive" && !a.drive)
    throw new SignedOut(
      `${email} is connected without Google Drive. Connect it again in Settings → Accounts with Drive ticked.`,
    );
  if (only === "cloud" && !a.cloud)
    throw new SignedOut(
      `${email} is connected without access to its Google Cloud projects. Sign in again in Settings → Accounts with that ticked.`,
    );
  // (An account connected before Mail could send only ever reads: its one kind of token serves for reading.)
  const narrow = !!only && (only !== "read" || !!a.write || !!a.drive || !!a.cloud),
    key = narrow ? `${only}|${email}` : email,
    kept = narrow ? readTokens : tokens;
  const have = kept.get(key);
  if (have && have.until > Date.now() + 60_000) return have;
  // Google hands out a token for fewer permissions than the sign-in has when asked for them by name.
  const { ok, json } = await token({
    refresh_token: a.refresh,
    client_id: c.id,
    client_secret: c.secret,
    grant_type: "refresh_token",
    ...(narrow
      ? { scope: only === "drive" ? DRIVE_SCOPE : only === "cloud" ? CLOUD_SCOPES.join(" ") : READ_SCOPE }
      : {}),
  });
  if (!ok) {
    if (json.error === "invalid_grant") {
      write({
        ...read(),
        gmail: accountsFull().map((x) => (x.email === email ? { ...x, refresh: "-", expired: true } : x)),
      });
      throw new SignedOut(`Google signed ${email} out. Connect it again in Settings → Accounts.`);
    }
    throw new Error(`Google: ${json.error_description || json.error || "couldn't sign in"}`);
  }
  // Never hand an app more than it was granted: if Google answered with a wider token than asked for, it isn't given out.
  const got = String(json.scope || "").split(" ");
  if (
    narrow &&
    (got.includes(GMAIL_SCOPE) ||
      (only !== "drive" && got.includes(DRIVE_SCOPE)) ||
      (only !== "cloud" && got.some((x) => CLOUD_SCOPES.includes(x))))
  )
    throw new Error("Google didn't give a token for just that, so none is handed to apps.");
  const t = { token: json.access_token as string, until: Date.now() + (Number(json.expires_in) || 3000) * 1000 };
  kept.set(key, t);
  return t;
}

const API = "https://gmail.googleapis.com/gmail/v1/users/me";

// Gmail lets one account spend so many "units" a minute (15,000; reading a conversation costs 10, sending 100), and
// the apps that were given Gmail spend from the same allowance. What's spent here is counted, requests wait when a
// good part of it is gone, and one that Gmail still turns away for it is tried again a little later.
const spent = new Map<string, { at: number; units: number }[]>();
const BUDGET = 7000;
function cost(method: string, p: string) {
  if (/\/send/.test(p)) return 100;
  if (/^\/drafts/.test(p)) return method === "GET" ? 5 : 15;
  if (/^\/threads/.test(p)) return 10;
  if (/^\/labels/.test(p)) return 1;
  return 5;
}
function spentLately(email: string) {
  const list = (spent.get(email) || []).filter((s) => Date.now() - s.at < 60_000);
  spent.set(email, list);
  return list.reduce((n, s) => n + s.units, 0);
}
/** A request to Gmail's API for one account, counted against its per-minute allowance (for subscriptions.ts). */
export const gmailApi = (email: string, pathAndQuery: string, init: { method?: string; json?: unknown } = {}) =>
  gmail(email, pathAndQuery, init);
async function gmail(
  email: string,
  pathAndQuery: string,
  init: { method?: string; json?: unknown; body?: Buffer; type?: string; base?: string } = {},
  again = true,
  tries = 0,
): Promise<any> {
  if (FAKE) return (await fakeMail()).fakeGmail(email, pathAndQuery, init);
  const units = cost(init.method || "GET", pathAndQuery);
  // (Waits at most a quarter of a minute for room; after that Gmail decides.)
  for (let i = 0; i < 15 && spentLately(email) + units > BUDGET; i++) await new Promise((r) => setTimeout(r, 1000));
  spent.get(email)!.push({ at: Date.now(), units });
  const t = await gmailToken(email);
  const res = await fetch(`${init.base || API}${pathAndQuery}`, {
    method: init.method || "GET",
    signal: AbortSignal.timeout(120_000),
    headers: {
      Authorization: `Bearer ${t.token}`,
      "User-Agent": UA,
      ...(init.json !== undefined
        ? { "Content-Type": "application/json" }
        : init.type
          ? { "Content-Type": init.type }
          : {}),
    },
    ...(init.json !== undefined
      ? { body: JSON.stringify(init.json) }
      : init.body
        ? { body: new Uint8Array(init.body) }
        : {}),
  });
  if (res.status === 401 && again) {
    tokens.delete(email);
    return gmail(email, pathAndQuery, init, false, tries);
  }
  const json: any = await res.json().catch(() => ({}));
  if (res.ok) return json;
  const msg = String(json?.error?.message || "");
  if (res.status === 429 || (res.status === 403 && /quota|rate limit/i.test(msg))) {
    // Too much was asked within a minute (here, or by an app using the same account): what can be asked again safely
    // is, after a pause; an email being sent is not, so it can't go out twice.
    if (tries < 2 && (init.method || "GET") === "GET") {
      await new Promise((r) => setTimeout(r, 4000 * (tries + 1)));
      return gmail(email, pathAndQuery, init, again, tries + 1);
    }
    console.warn(
      `Gmail's per-minute limit was reached for ${email}; ${spentLately(email)} units were spent from here in the last minute.`,
    );
    throw new Error(
      `Gmail is asked too much right now for ${email} (its per-minute limit; ${spentLately(email)} of 15,000 units came from here, the rest from apps using the same account). Wait a minute and try again.`,
    );
  }
  if (
    /has not been used|is disabled|accessNotConfigured|SERVICE_DISABLED/i.test(
      msg + JSON.stringify(json?.error?.errors || []),
    )
  )
    throw new Error("The Gmail API isn't switched on for your Google project (Settings → Accounts has the steps).");
  if (res.status === 403 && /insufficient|scope|permission/i.test(msg))
    throw new Error(
      `${email} is connected for reading only. Connect it again in Settings → Accounts to organise and send mail.`,
    );
  throw new Error(`Gmail answered ${res.status}${msg ? `: ${msg.slice(0, 160)}` : ""}`);
}
/** Organising and sending need an account connected for it. */
function writable(email: string) {
  if (!accountsFull().find((a) => a.email === email)?.write)
    throw new Error(
      `${email} is connected for reading only. Connect it again in Settings → Accounts to organise and send mail.`,
    );
}

export interface Mail {
  id: string;
  account: string;
  subject: string;
  /** The sender's name (their address when they gave none). */ from: string;
  address: string;
  date: string;
  snippet: string;
  attachment: boolean;
  unread: boolean;
}
/** "Ann Lee <ann@x.org>" as a name and an address. */
function sender(from: string) {
  const address = (from.match(/<([^>]+)>\s*$/)?.[1] || (from.includes("@") ? from : "")).trim();
  return {
    name:
      from
        .replace(/\s*<[^>]*>\s*$/, "")
        .replace(/^"|"$/g, "")
        .trim() || address,
    address,
  };
}
const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " };
const plain = (s: unknown) =>
  String(s || "")
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_m, e: string) => ENT[e])
    .replace(/[​-‏͏]/g, "")
    .trim();
const header = (m: any, name: string) =>
  plain((m.payload?.headers || []).find((h: any) => String(h.name).toLowerCase() === name)?.value);

/** What Gmail's own search finds (its search words work: from:, subject:, newer_than:2m, has:attachment), newest first. */
export const searchMail = async (email: string, query: string, max = 10): Promise<Mail[]> =>
  (await listMail(email, query, max)).mails;

/** The same, a page at a time: `next` (when there's more) is handed back as `page` for the following ones. */
export async function listMail(
  email: string,
  query: string,
  max = 10,
  page = "",
): Promise<{ mails: Mail[]; next: string }> {
  const found = await gmail(
    email,
    `/messages?${new URLSearchParams({ maxResults: String(Math.min(30, max)), ...(query.trim() ? { q: query.trim().slice(0, 300) } : { labelIds: "INBOX" }), ...(/^[\w-]{1,200}$/.test(page) ? { pageToken: page } : {}) })}`,
  );
  const ids: string[] = (found.messages || [])
    .map((m: any) => String(m.id))
    .filter((id: string) => /^[\w-]+$/.test(id));
  const mails = await Promise.all(
    ids.map(async (id): Promise<Mail> => {
      const m = await gmail(email, `/messages/${id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From`);
      const who = sender(header(m, "from"));
      return {
        id,
        account: email,
        subject: header(m, "subject") || "(no subject)",
        from: who.name,
        address: who.address,
        date: m.internalDate ? new Date(Number(m.internalDate)).toISOString() : "",
        snippet: plain(m.snippet),
        attachment: (m.payload?.parts || []).some((p: any) => p?.filename),
        unread: (m.labelIds || []).includes("UNREAD"),
      };
    }),
  );
  return { mails, next: typeof found.nextPageToken === "string" ? found.nextPageToken : "" };
}

const partsOf = (m: any) => {
  const parts: any[] = [];
  const walk = (p: any) => {
    if (!p) return;
    parts.push(p);
    for (const c of p.parts || []) walk(c);
  };
  walk(m.payload);
  return parts;
};

/** The name a part is shown under inside the email's own text ("cid:…"), if it has one. */
const contentId = (p: any) =>
  String((p.headers || []).find((h: any) => String(h.name).toLowerCase() === "content-id")?.value || "").replace(
    /^<|>$/g,
    "",
  );
async function partFile(email: string, id: string, part: any) {
  const data =
    part.body?.data ||
    (part.body?.attachmentId
      ? (await gmail(email, `/messages/${id}/attachments/${encodeURIComponent(String(part.body.attachmentId))}`)).data
      : "");
  return {
    name: String(part.filename || "file"),
    type: String(part.mimeType || "application/octet-stream"),
    data: Buffer.from(String(data || ""), "base64url"),
  };
}
/** One attached file of an email, by its place among the attachments (`files` of readMail). */
export async function mailAttachment(email: string, id: string, n: number) {
  if (!/^[\w-]{6,40}$/.test(id)) throw new Error("No such email.");
  const part = partsOf(await gmail(email, `/messages/${id}?format=full`)).filter((p) => p.filename)[n];
  if (!part) throw new Error("No such attachment.");
  return partFile(email, id, part);
}
/** A picture an email shows inside its text, by the name the text uses for it. Only pictures are handed out. */
export async function mailInline(email: string, id: string, cid: string) {
  if (!/^[\w-]{6,40}$/.test(id)) throw new Error("No such email.");
  const part = partsOf(await gmail(email, `/messages/${id}?format=full`)).find(
    (p) => contentId(p) === cid && /^image\/(png|jpe?g|gif|webp)$/i.test(String(p.mimeType)),
  );
  if (!part) throw new Error("No such picture.");
  return partFile(email, id, part);
}

/** One email as text: its words (the plain part, else the HTML with its tags taken out), and its attachments' names. */
export async function readMail(email: string, id: string) {
  if (!/^[\w-]{6,40}$/.test(id)) throw new Error("No such email.");
  return fullMail(email, await gmail(email, `/messages/${id}?format=full`));
}
function fullMail(email: string, m: any) {
  const id = String(m.id),
    labels: string[] = m.labelIds || [];
  const parts = partsOf(m),
    who = sender(header(m, "from"));
  const body = (type: string) =>
    parts
      .filter((p) => p.mimeType === type && p.body?.data && !p.filename)
      .map((p) => Buffer.from(String(p.body.data), "base64url").toString("utf8"))
      .join("\n");
  const html = body("text/html");
  const text =
    body("text/plain").trim() ||
    plain(
      html
        .replace(/<(style|script|head)\b[\s\S]*?<\/\1\s*>/gi, "")
        .replace(/<(br|\/p|\/div|\/tr|\/h\d|\/li)\b[^>]*>/gi, "\n")
        .replace(/<[^>]+>/g, " "),
    )
      .replace(/[ \t]+/g, " ")
      .replace(/\n\s*\n\s*\n+/g, "\n\n");
  return {
    id,
    account: email,
    subject: header(m, "subject") || "(no subject)",
    from: header(m, "from"),
    to: header(m, "to"),
    date: m.internalDate ? new Date(Number(m.internalDate)).toISOString() : "",
    text: text.slice(0, 30_000),
    attachments: parts
      .filter((p) => p.filename)
      .map((p) => String(p.filename))
      .slice(0, 20),
    // For the Mail page: who it's from, the email as its sender laid it out, and the files with their sizes.
    name: who.name,
    address: who.address,
    unread: labels.includes("UNREAD"),
    html: html.slice(0, 2_000_000),
    // (A picture the email shows inside its text isn't listed as a file; `n` stays its place among all of them.)
    files: parts
      .filter((p) => p.filename)
      .slice(0, 40)
      .map((p, n) => ({ n, name: String(p.filename), size: Number(p.body?.size) || 0, cid: contentId(p) }))
      .filter((f) => !f.cid || !html.includes(`cid:${f.cid}`))
      .map(({ cid: _cid, ...f }) => f),
    labels: labels.filter((l) => /^Label_/.test(l)),
    bcc: header(m, "bcc"),
    // For answering it: the conversation it's in, who else got it, where answers should go, and its place in the thread.
    threadId: String(m.threadId || ""),
    cc: header(m, "cc"),
    replyTo: header(m, "reply-to"),
    messageId: header(m, "message-id"),
    references: header(m, "references"),
    mine: labels.includes("SENT"),
    draft: labels.includes("DRAFT"),
  };
}

// ---- Conversations, for the Mail page -----------------------------------------------------------------------------------

/** A conversation in a list: its subject, who wrote in it, its newest email's date and first words. */
export interface Thread {
  id: string;
  account: string;
  subject: string;
  from: string;
  date: string;
  snippet: string;
  count: number;
  unread: boolean;
  starred: boolean;
  attachment: boolean;
  draft: boolean;
}
/** The places to look: Gmail's own ("" is all mail), or one of the person's labels (by its id). */
export const BOXES = ["INBOX", "STARRED", "SENT", "DRAFT", "SPAM", "TRASH", ""];
const isLabel = (id: string) => /^Label_[\w-]{1,60}$/.test(id);
const threadsKept = new Map<string, { history: string; thread: Thread }>();

/** The conversations in one place (or what a search finds anywhere), newest first, a page at a time. */
export async function listThreads(
  email: string,
  o: { query?: string; box?: string; max?: number; page?: string },
): Promise<{ threads: Thread[]; next: string }> {
  const query = (o.query || "").trim().slice(0, 300),
    box = BOXES.includes(o.box || "") || isLabel(o.box || "") ? o.box! : "INBOX";
  const found = await gmail(
    email,
    `/threads?${new URLSearchParams({
      maxResults: String(Math.min(30, o.max || 20)),
      ...(query ? { q: query } : {}),
      ...(box && !query ? { labelIds: box } : {}),
      ...(box === "SPAM" || box === "TRASH" ? { includeSpamTrash: "true" } : {}),
      ...(/^[\w-]{1,200}$/.test(o.page || "") ? { pageToken: o.page! } : {}),
    })}`,
  );
  const listed: { id: string; history: string }[] = (found.threads || [])
    .map((t: any) => ({ id: String(t.id), history: String(t.historyId || "") }))
    .filter((t: { id: string }) => /^[\w-]+$/.test(t.id));
  // A conversation that hasn't changed since it was last listed (Gmail says so with its history number) isn't asked
  // about again: looking at the list once more then costs next to nothing.
  const summary = async ({ id, history }: { id: string; history: string }): Promise<Thread> => {
    const key = `${email}/${id}`,
      kept = threadsKept.get(key);
    if (kept && history && kept.history === history) return kept.thread;
    const t = await gmail(email, `/threads/${id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From`);
    const all: any[] = t.messages || [],
      last = all.at(-1) || {},
      has = (label: string) => all.some((m) => (m.labelIds || []).includes(label));
    // Who wrote in it, each once, in the order they joined; the person's own emails are "me".
    const names = [
      ...new Set(
        all.map((m) =>
          (m.labelIds || []).some((l: string) => l === "SENT" || l === "DRAFT") ? "me" : sender(header(m, "from")).name,
        ),
      ),
    ];
    const thread: Thread = {
      id,
      account: email,
      subject: header(all[0] || {}, "subject") || "(no subject)",
      from: names.slice(-3).join(", ") || "(nobody)",
      date: last.internalDate ? new Date(Number(last.internalDate)).toISOString() : "",
      snippet: plain(last.snippet),
      count: all.length,
      unread: has("UNREAD"),
      starred: has("STARRED"),
      attachment: all.some((m) => (m.payload?.parts || []).some((p: any) => p?.filename)),
      draft: has("DRAFT"),
    };
    if (threadsKept.size > 3000) threadsKept.clear();
    if (history) threadsKept.set(key, { history, thread });
    return thread;
  };
  // (A few at a time, not all at once.)
  const threads: Thread[] = [];
  for (let i = 0; i < listed.length; i += 8) threads.push(...(await Promise.all(listed.slice(i, i + 8).map(summary))));
  return { threads, next: typeof found.nextPageToken === "string" ? found.nextPageToken : "" };
}
/** How many conversations in the inbox are unread. */
export async function unreadCount(email: string): Promise<number> {
  return Number((await gmail(email, "/labels/INBOX")).threadsUnread) || 0;
}
/** The person's own labels (not Gmail's built-in places), by name. */
export async function listLabels(email: string): Promise<{ id: string; name: string }[]> {
  const all: any[] = (await gmail(email, "/labels")).labels || [];
  return all
    .filter((l) => l?.type === "user" && isLabel(String(l.id)))
    .map((l) => ({ id: String(l.id), name: String(l.name) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** A whole conversation, oldest email first. By its id, or (`byMessage`) by the id of one of its emails. */
export async function readThread(email: string, id: string, byMessage = false) {
  if (!/^[\w-]{6,40}$/.test(id)) throw new Error("No such conversation.");
  const threadId = byMessage ? String((await gmail(email, `/messages/${id}?format=minimal`)).threadId || "") : id;
  const t = await gmail(email, `/threads/${threadId}?format=full`);
  const messages = ((t.messages || []) as any[]).map((m) => fullMail(email, m));
  if (!messages.length) throw new Error("No such conversation.");
  const labels = new Set<string>(((t.messages || []) as any[]).flatMap((m) => m.labelIds || []));
  return {
    id: threadId,
    account: email,
    subject: messages[0].subject,
    messages,
    unread: labels.has("UNREAD"),
    starred: labels.has("STARRED"),
    inbox: labels.has("INBOX"),
    trash: labels.has("TRASH"),
    spam: labels.has("SPAM"),
    labels: [...labels].filter(isLabel),
  };
}

const MOVES: Record<string, { add?: string[]; remove?: string[] }> = {
  read: { remove: ["UNREAD"] },
  unread: { add: ["UNREAD"] },
  archive: { remove: ["INBOX"] },
  inbox: { add: ["INBOX"] },
  star: { add: ["STARRED"] },
  unstar: { remove: ["STARRED"] },
  spam: { add: ["SPAM"], remove: ["INBOX"] },
  notspam: { add: ["INBOX"], remove: ["SPAM"] },
};
/** Organising a conversation: read or unread, archived, starred, spam, labelled ("label:<id>", "unlabel:<id>"), or
 *  moved to the bin and back (Gmail empties the bin after 30 days; nothing is deleted for good from here). */
export async function moveThread(email: string, id: string, action: string) {
  if (!/^[\w-]{6,40}$/.test(id)) throw new Error("No such conversation.");
  writable(email);
  if (action === "trash" || action === "untrash")
    return void (await gmail(email, `/threads/${id}/${action}`, { method: "POST" }));
  const [verb, label] = action.split(":");
  const move =
    (verb === "label" || verb === "unlabel") && isLabel(label || "")
      ? verb === "label"
        ? { add: [label] }
        : { remove: [label] }
      : MOVES[action];
  if (!move) throw new Error("That can't be done to a conversation.");
  await gmail(email, `/threads/${id}/modify`, {
    method: "POST",
    json: { addLabelIds: move.add || [], removeLabelIds: move.remove || [] },
  });
}

/** People to suggest while an address is typed: who the account wrote to lately (first), and who wrote to it. Taken
 *  from the mail itself, so no permission for Google's contacts is asked for. Kept for a quarter of an hour. */
const contactsKept = new Map<string, { at: number; list: { name: string; address: string }[] }>();
export async function contacts(email: string): Promise<{ name: string; address: string }[]> {
  const kept = contactsKept.get(email);
  if (kept && Date.now() - kept.at < 15 * 60_000) return kept.list;
  const seen = new Map<string, { name: string; address: string; n: number }>();
  for (const [label, heads, weight, most] of [
    ["SENT", ["To", "Cc"], 3, "40"],
    ["INBOX", ["From"], 1, "25"],
  ] as const) {
    const ids: string[] = (
      (await gmail(email, `/messages?${new URLSearchParams({ labelIds: label, maxResults: most })}`)).messages || []
    ).map((m: any) => String(m.id));
    // (A few at a time: Gmail limits how fast one account may be asked.)
    for (let i = 0; i < ids.length; i += 15) {
      for (const m of await Promise.all(
        ids
          .slice(i, i + 15)
          .map((id) =>
            gmail(email, `/messages/${id}?format=metadata&${heads.map((h) => `metadataHeaders=${h}`).join("&")}`).catch(
              () => null,
            ),
          ),
      )) {
        for (const h of heads)
          for (const one of header(m || {}, h.toLowerCase()).split(/,(?![^"]*"[^"]*(?:"[^"]*"[^"]*)*$)/)) {
            const who = sender(one.trim()),
              key = who.address.toLowerCase();
            if (
              !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(key) ||
              key === email.toLowerCase() ||
              /no-?reply|donotreply|notification/i.test(key)
            )
              continue;
            const was = seen.get(key);
            seen.set(key, {
              name: was?.name && was.name !== was.address ? was.name : who.name,
              address: who.address,
              n: (was?.n || 0) + weight,
            });
          }
      }
    }
  }
  const list = [...seen.values()]
    .sort((a, b) => b.n - a.n)
    .slice(0, 300)
    .map(({ name, address }) => ({ name: name === address ? "" : name, address }));
  contactsKept.set(email, { at: Date.now(), list });
  return list;
}

// ---- Writing: sending, and Gmail's drafts ----------------------------------------------------------------------------------

export interface Outgoing {
  to: string;
  cc?: string;
  bcc?: string;
  subject: string;
  /** The email's text, plain; and as written with its formatting (pictures in the text are data: URLs). */
  text: string;
  html?: string;
  /** Files to attach, as base64. */
  files?: { name: string; type?: string; data: string }[];
  /** Files that go along from an email already in the account (a forward's original, a draft being continued): its
   *  id, and their places among its files. */
  carry?: { id: string; files: number[] };
  /** The email this answers (its id): the answer joins its conversation. */
  reply?: string;
  /** The email this passes on (its id): its text goes under the new one. */
  forward?: string;
  /** Put the original's text under the reply (a forward always carries it). */
  quote?: boolean;
  /** For a draft that's continued: the conversation it's in and the emails it follows, as the draft had them. */
  thread?: string;
  inReplyTo?: string;
  references?: string;
  /** The Gmail draft this was kept as so far: replaced when saved again, removed when sent. */
  draftId?: string;
}
const oneLine = (s: unknown, max = 2000) =>
  String(s ?? "")
    .replace(/[\r\n\0]+/g, " ")
    .trim()
    .slice(0, max);
/** A header's words: as they are when plain, else as encoded words (RFC 2047), a few characters each. */
function words(s: string) {
  if (/^[\x20-\x7e]*$/.test(s)) return s;
  const chars = [...s],
    out: string[] = [];
  for (let i = 0; i < chars.length; i += 12)
    out.push(`=?UTF-8?B?${Buffer.from(chars.slice(i, i + 12).join(""), "utf8").toString("base64")}?=`);
  return out.join("\r\n ");
}
/** "Ann <a@b.c>, d@e.f" as a header's value; throws on anything that isn't an address. */
function addresses(list: unknown, field: string): string {
  return oneLine(list)
    .split(/[,;](?![^"]*"[^"]*(?:"[^"]*"[^"]*)*$)/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((one) => {
      const who = sender(one),
        address = who.address || one;
      if (!/^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/.test(address))
        throw new Error(`"${one}" (${field}) isn't an email address.`);
      return who.name && who.name !== address
        ? `${/^[\w .'-]+$/.test(who.name) ? `"${who.name}"` : words(who.name)} <${address}>`
        : address;
    })
    .join(", ");
}
const wrapped = (data: Buffer) => data.toString("base64").replace(/.{76}/g, "$&\r\n");
const quoted = (text: string) =>
  text
    .split("\n")
    .map((l) => (l ? `> ${l}` : ">"))
    .join("\n");
const escaped = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** Formatted text as it may go into an email: nothing that runs. */
const tame = (html: string) =>
  html
    .replace(/<(script|iframe|object|embed|form)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<(script|iframe|object|embed|form|meta|link|base)\b[^>]*>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src)\s*=\s*(["']?)\s*javascript:[^"'>\s]*/gi, "$1=$2#");
/** Another email's layout as it goes under a reply or a forward: what's inside its body. */
const inner = (html: string) =>
  tame(html)
    .replace(/<!doctype[^>]*>/gi, "")
    .replace(/<\/?(html|body|head)\b[^>]*>/gi, "")
    .replace(/<title\b[\s\S]*?<\/title\s*>/gi, "");
type Blob = { name: string; type: string; data: Buffer };
const piece = (headers: string[], body: string) => `${headers.join("\r\n")}\r\n\r\n${body}`;
function several(kind: string, parts: string[]) {
  const edge = `=_${kind}_${crypto.randomBytes(12).toString("hex")}`;
  return piece(
    [`Content-Type: multipart/${kind}; boundary="${edge}"`],
    `${parts.map((p) => `--${edge}\r\n${p}\r\n`).join("")}--${edge}--\r\n`,
  );
}
/** A file's name: plain for programs that only read that, and in full beside it (RFC 2231). */
function named(f: Blob, how: string) {
  const ascii = f.name.replace(/[^\x20-\x7e]|["\\]/g, "_"),
    full = encodeURIComponent(f.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return [
    `Content-Type: ${f.type}; name="${ascii}"`,
    `Content-Disposition: ${how}; filename="${ascii}"; filename*=UTF-8''${full}`,
    "Content-Transfer-Encoding: base64",
  ];
}

/** The email as it's handed to Gmail (RFC 822), and the conversation it joins. A draft may still lack who it's for. */
async function compose(email: string, o: Outgoing, draft: boolean): Promise<{ raw: string; threadId: string }> {
  const to = addresses(o.to, "To"),
    cc = addresses(o.cc, "Cc"),
    bcc = addresses(o.bcc, "Bcc");
  if (!draft && !to && !cc && !bcc) throw new Error("Who is it for? Add an address.");
  let text = String(o.text || "")
      .replace(/\r\n/g, "\n")
      .slice(0, 500_000),
    html = typeof o.html === "string" && o.html.trim() ? tame(o.html.slice(0, 12_000_000)) : "";
  const origin = o.reply || o.forward ? await readMail(email, String(o.reply || o.forward)) : null;
  const files: Blob[] = (Array.isArray(o.files) ? o.files : [])
    .slice(0, 25)
    .map((f) => ({
      name: oneLine(f?.name, 200) || "file",
      type: /^[\w.+-]+\/[\w.+-]+$/.test(String(f?.type)) ? String(f.type) : "application/octet-stream",
      data: Buffer.from(String(f?.data || ""), "base64"),
    }));
  if (o.carry && /^[\w-]{6,40}$/.test(String(o.carry.id)))
    for (const n of (Array.isArray(o.carry.files) ? o.carry.files : []).slice(0, 25))
      files.push(await mailAttachment(email, o.carry.id, Number(n)));
  if (origin && (o.forward || o.quote)) {
    const when = new Date(origin.date).toUTCString();
    const lead = o.forward
      ? `---------- Forwarded message ----------\nFrom: ${origin.from}\nDate: ${when}\nSubject: ${origin.subject}\nTo: ${origin.to}`
      : `On ${when}, ${origin.from} wrote:`;
    text += o.forward ? `\n\n${lead}\n\n${origin.text}` : `\n\n${lead}\n${quoted(origin.text)}`;
    if (html)
      html += `<br><div>${escaped(lead).replace(/\n/g, "<br>")}</div>${o.forward ? "<br>" : ""}<blockquote style="margin:0 0 0 .8ex;border-left:1px solid #ccc;padding-left:1ex">${origin.html ? inner(origin.html) : escaped(origin.text).replace(/\n/g, "<br>")}</blockquote>`;
  }
  // Pictures in the text travel inside the email, and the text points at them by name.
  const inline: (Blob & { cid: string })[] = [];
  html = html.replace(
    /(<img\b[^>]*?\ssrc\s*=\s*)(["'])data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/=\s]+)\2/gi,
    (_m, lead: string, q: string, type: string, data: string) => {
      const cid = `picture${inline.length + 1}.${crypto.randomBytes(6).toString("hex")}@mail`;
      inline.push({
        cid,
        name: `picture${inline.length + 1}.${type.split("/")[1]}`,
        type,
        data: Buffer.from(data, "base64"),
      });
      return `${lead}${q}cid:${cid}${q}`;
    },
  );
  if ([...files, ...inline].reduce((n, f) => n + f.data.length, 0) > 24e6)
    throw new Error("The attachments are too large together (Gmail takes about 24 MB).");

  const follows =
    origin && o.reply && origin.messageId
      ? { reply: origin.messageId, refs: `${origin.references} ${origin.messageId}` }
      : o.inReplyTo
        ? { reply: o.inReplyTo, refs: o.references || o.inReplyTo }
        : null;
  // (No From: Gmail puts the account's own name and address there.)
  const head = [
    ...(to ? [`To: ${to}`] : []),
    ...(cc ? [`Cc: ${cc}`] : []),
    ...(bcc ? [`Bcc: ${bcc}`] : []),
    `Subject: ${words(oneLine(o.subject, 900))}`,
    "MIME-Version: 1.0",
    ...(follows ? [`In-Reply-To: ${oneLine(follows.reply)}`, `References: ${oneLine(follows.refs)}`] : []),
  ];
  const words64 = (type: string, s: string) =>
    piece(
      [`Content-Type: ${type}; charset=UTF-8`, "Content-Transfer-Encoding: base64"],
      wrapped(Buffer.from(s, "utf8")),
    );
  let body = words64("text/plain", text);
  if (html) {
    body = several("alternative", [body, words64("text/html", `<div dir="auto">${html}</div>`)]);
    if (inline.length)
      body = several("related", [
        body,
        ...inline.map((f) => piece([...named(f, "inline"), `Content-ID: <${f.cid}>`], wrapped(f.data))),
      ]);
  }
  if (files.length)
    body = several("mixed", [body, ...files.map((f) => piece(named(f, "attachment"), wrapped(f.data)))]);
  return {
    raw: `${head.join("\r\n")}\r\n${body}`,
    threadId:
      (origin && o.reply ? origin.threadId : "") ||
      (/^[\w-]{6,40}$/.test(String(o.thread || "")) ? String(o.thread) : ""),
  };
}
/** Hands an email to Gmail as the email itself, with what Gmail should know about it beside it. */
function upload(email: string, pathAndQuery: string, method: string, about: object, raw: string) {
  const outer = `=_send_${crypto.randomBytes(12).toString("hex")}`;
  return gmail(email, pathAndQuery, {
    method,
    base: "https://gmail.googleapis.com/upload/gmail/v1/users/me",
    type: `multipart/related; boundary="${outer}"`,
    body: Buffer.from(
      `--${outer}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(about)}\r\n--${outer}\r\nContent-Type: message/rfc822\r\n\r\n${raw}\r\n--${outer}--\r\n`,
      "utf8",
    ),
  });
}
const draftId = (id: unknown) => (/^[\w-]{1,60}$/.test(String(id || "")) ? String(id) : "");

/** Sends an email from one connected account, as the person wrote it. Only the Mail page's Send button leads here,
 *  and its Unsubscribe button (the email a sender asks for, to take someone off its list). */
export async function sendMail(email: string, o: Outgoing): Promise<{ id: string; threadId: string }> {
  writable(email);
  const { raw, threadId } = await compose(email, o, false);
  const sent = await upload(email, "/messages/send?uploadType=multipart", "POST", threadId ? { threadId } : {}, raw);
  // What was kept of it under Drafts has done its job.
  if (draftId(o.draftId)) await deleteDraft(email, o.draftId!).catch(() => {});
  return { id: String(sent.id || ""), threadId: String(sent.threadId || "") };
}

/** Keeps an email that's being written under Gmail's Drafts (a new draft, or in place of the one it was kept as). */
export async function saveDraft(email: string, o: Outgoing) {
  writable(email);
  const { raw, threadId } = await compose(email, o, true),
    had = draftId(o.draftId);
  const about = { message: threadId ? { threadId } : {} };
  // (A draft that was sent or removed elsewhere meanwhile is kept as a new one.)
  const kept = had
    ? await upload(email, `/drafts/${had}?uploadType=multipart`, "PUT", about, raw).catch(() =>
        upload(email, "/drafts?uploadType=multipart", "POST", about, raw),
      )
    : await upload(email, "/drafts?uploadType=multipart", "POST", about, raw);
  const messageId = String(kept.message?.id || "");
  // Its files are part of the kept draft now: they're told back, to go along from there the next time.
  const files = messageId ? (await readMail(email, messageId)).files : [];
  return { draftId: String(kept.id || ""), messageId, files };
}
export async function deleteDraft(email: string, id: string) {
  writable(email);
  if (draftId(id)) await gmail(email, `/drafts/${draftId(id)}`, { method: "DELETE" });
}
/** A draft to go on writing, by the id of its email: its fields, its text with the pictures in it, its files. */
export async function readDraft(email: string, messageId: string) {
  if (!/^[\w-]{6,40}$/.test(messageId)) throw new Error("No such draft.");
  let id = "",
    page = "";
  for (let i = 0; i < 6 && !id; i++) {
    const got = await gmail(
      email,
      `/drafts?${new URLSearchParams({ maxResults: "100", ...(page ? { pageToken: page } : {}) })}`,
    );
    id = String(((got.drafts || []) as any[]).find((d) => d?.message?.id === messageId)?.id || "");
    page = String(got.nextPageToken || "");
    if (!page) break;
  }
  if (!id) throw new Error("That draft isn't there any more.");
  const raw = await gmail(email, `/messages/${messageId}?format=full`),
    m = fullMail(email, raw);
  let html = m.html;
  for (const p of partsOf(raw).filter(
    (p) => contentId(p) && html.includes(`cid:${contentId(p)}`) && /^image\//.test(String(p.mimeType)),
  )) {
    const f = await partFile(email, messageId, p);
    html = html.split(`cid:${contentId(p)}`).join(`data:${f.type};base64,${f.data.toString("base64")}`);
  }
  return {
    draftId: id,
    messageId,
    thread: m.threadId,
    to: m.to,
    cc: m.cc,
    bcc: m.bcc,
    subject: m.subject === "(no subject)" ? "" : m.subject,
    text: m.text,
    html: html
      ? inner(html)
          .trim()
          .replace(/^<div dir="auto">([\s\S]*)<\/div>$/, "$1")
      : "",
    files: m.files,
    inReplyTo: header(raw, "in-reply-to"),
    references: m.references,
  };
}
