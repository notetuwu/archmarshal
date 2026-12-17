// Connecting a Google account: Google's sign-in page, and the one-off server on this computer its answer comes back to.
import crypto from "node:crypto";
import http from "node:http";
import { readSettings } from "../store";
import {
  GMAIL_SCOPE,
  DRIVE_SCOPE,
  CLOUD_SCOPES,
  read,
  write,
  client,
  accountsFull,
  gmailAccounts,
  driveAccount,
  cloudAccount,
} from "./store";
import { tokens, readTokens, token } from "./token";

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
