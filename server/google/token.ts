// The tokens Gmail, Drive and Google Cloud are asked with: swapped for at Google, kept for a while, narrowed for apps.
import {
  READ_SCOPE,
  GMAIL_SCOPE,
  DRIVE_SCOPE,
  CLOUD_SCOPES,
  UA,
  type Client,
  read,
  write,
  client,
  accountsFull,
  gmailAccounts,
} from "./store";

/** Saves the ID and secret (null removes them). Accounts connected with another ID are forgotten. */
export async function setClient(next: Client | null) {
  const s = read(),
    before = s.client?.id;
  if (next) s.client = next;
  else delete s.client;
  write(s);
  if (before !== next?.id) for (const a of gmailAccounts()) await gmailSignOut(a.email);
}

export const tokens = new Map<string, { token: string; until: number }>();
/** Tokens that can only read, for the apps opened inside. */
export const readTokens = new Map<string, { token: string; until: number }>();

export async function token(params: Record<string, string>) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": UA },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(30000),
  });
  return { ok: res.ok, json: (await res.json().catch(() => ({}))) as any };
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
