// A visitor's question answered: invites, codes, signing out, the theme, and then (signed in) the guest's Drive and
// their own links for apps.
import fsp from "node:fs/promises";
import { wallpaperFile } from "../../http/wallpaper";
import { appVisitor, guestOf } from "../access";
import { LIMITS, take } from "../limits";
import { deliverMail } from "../mail";
import { guestTheme } from "../page";
import { shareOf, sharesWithEmail } from "../store";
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
} from "../tokens";
import { json, no, type Ask, type Reply } from "./reply";
import { drive } from "./drive";
import { appLinks } from "./own-links";
const cookie = (name: string, value: string, ms: number) =>
  `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${ms / 1000}`;
export async function answer(a: Ask, url: URL, say: (who: string) => void): Promise<Reply> {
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
    // (A large one goes smaller and as WebP, as to the owner's page: http/wallpaper.ts.)
    const f = await wallpaperFile(wall[1] as "dark" | "light", wall[2]);
    const bytes = f && (await fsp.readFile(f.file).catch(() => null));
    if (!f || !bytes) throw no(404, "That file isn't there.");
    return {
      do: "bytes",
      bytes,
      type: f.type,
      keep: 300,
      who: g.email,
    };
  }
  if (p.startsWith("/api/drive/")) return drive(g, p.slice("/api/drive".length), url, method, a.body);
  if (p === "/api/applinks" || p.startsWith("/api/applinks/")) return appLinks(g, p, method, a.body);
  return json(404, { error: "Not found." }, g.email);
}
