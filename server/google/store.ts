// Google's side kept here: the scopes asked for, the sign-in ID and the connected accounts in data/google.json, and
// the made-up mailbox tests use instead of Gmail.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { DATA } from "../store";

const FILE = path.join(DATA, "google.json");
export const READ_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.modify";
/** Every file in Drive: what the trip planner's own sign-in asks for too (it syncs trips into folders other people
 *  share). Asked for only when ticked at connecting; here it's only ever handed on to the apps granted Drive. */
export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive";
/** Reading (not changing) the account's Google Cloud projects and their billing: what the trip planner's own sign-in
 *  asks for to show a Gemini key's exact limits. Asked for only when ticked; only ever handed on to the apps granted it. */
export const CLOUD_SCOPES = [
  "https://www.googleapis.com/auth/cloud-platform.read-only",
  "https://www.googleapis.com/auth/cloud-billing.readonly",
];
export const UA = "portal (local)";

export interface Client {
  id: string;
  secret: string;
}
export interface Account {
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
export const FAKE = process.env.MAIL_FAKE === "1";
let fake: Promise<{
  FAKE_ACCOUNT: string;
  fakeGmail: (email: string, p: string, init: object) => Promise<any>;
}> | null = null;
export const fakeMail = () =>
  (fake ||= import(/* @vite-ignore */ pathToFileURL(path.join(process.cwd(), "tests", "mail-fake.ts")).href));
const FAKE_ACCOUNTS: Account[] = [{ email: "you@example.com", refresh: "-", write: true }];

/** The file as last read or written (only Archmarshal writes it): read once, not on every question. Each caller gets a
 *  copy of its own, so one that changes what it got changes nothing until it writes. */
let kept: Saved | null = null;
export function read(): Saved {
  if (FAKE) return { client: { id: "fake", secret: "fake" }, gmail: FAKE_ACCOUNTS };
  if (!kept) {
    try {
      kept = JSON.parse(fs.readFileSync(FILE, "utf8")) || {};
    } catch {
      kept = {};
    }
  }
  return structuredClone(kept!);
}
export function write(s: Saved) {
  if (FAKE) return;
  fs.mkdirSync(DATA, { recursive: true });
  kept = null;
  fs.writeFileSync(FILE, JSON.stringify(s, null, 2), { mode: 0o600 });
  kept = structuredClone(s);
}
export const client = () => {
  const c = read().client;
  return c?.id && c.secret ? c : null;
};
/** The sign-in ID with its secret, for the person to copy (Settings → Accounts): only ever sent when they press Copy. */
export const clientForCopy = () => client();
export const accountsFull = () => (read().gmail || []).filter((a) => a?.email && typeof a.refresh === "string");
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
  const picked = read().driveEmail || "";
  return with_.includes(picked) ? picked : with_[0] || "";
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
