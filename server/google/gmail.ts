// Asking Gmail's API for one account, counted against its per-minute allowance, with its errors said plainly.
import { UA, FAKE, fakeMail, accountsFull } from "./store";
import { tokens, gmailToken } from "./token";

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
export async function gmail(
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
export function writable(email: string) {
  if (!accountsFull().find((a) => a.email === email)?.write)
    throw new Error(
      `${email} is connected for reading only. Connect it again in Settings → Accounts to organise and send mail.`,
    );
}
