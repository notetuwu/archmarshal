// Google (Settings → Accounts, /api/google/…): the sign-in ID, the Gmail accounts, connecting and forgetting one.
import { liveApps } from "../apps/registry";
import {
  clientForCopy,
  setDriveAccount,
  gmailSignOut,
  googleStatus,
  parseClient,
  setClient,
  startGmailSignIn,
} from "../google";
import { type Req, type Res, body, json } from "./respond";

/** The Google sign-in ID saved in the trip planner (its Settings → Accounts), to use here too: asked for only when
 *  the person presses the button for it. */
async function plannerGoogleClient(): Promise<{ id: string; secret: string }> {
  const trip = (await liveApps()).find((a) => a.id === "trip" && a.running);
  const res = trip
    ? await fetch(`${trip.url}/api/sync/client`, { signal: AbortSignal.timeout(8000) }).catch(() => null)
    : null;
  const c: any = res?.ok ? await res.json().catch(() => null) : null;
  if (!c?.id || !c?.secret)
    throw new Error(
      res
        ? "The trip planner has no Google client saved (its Settings → Accounts)."
        : "The trip planner isn't running.",
    );
  return { id: String(c.id), secret: String(c.secret) };
}

export async function googleRoutes(req: Req, res: Res, url: URL): Promise<boolean> {
  const { method } = req,
    p = url.pathname;
  if (p === "/api/google/drive-account" && method === "PUT") {
    setDriveAccount(String((await body(req)).email || ""));
    return json(res, 200, googleStatus());
  }
  // Google (Settings → Accounts): the sign-in ID, the Gmail accounts, connecting and forgetting one.
  if (p === "/api/google" && method === "GET") return json(res, 200, googleStatus());
  if (p === "/api/google/client" && method === "PUT") {
    const b = await body(req);
    try {
      // "from the trip planner": the client it has saved, which works here too once the Gmail API is on in its project.
      if (b.fromPlanner) {
        const c = await plannerGoogleClient();
        await setClient(parseClient(c.id, c.secret));
      } else await setClient(parseClient(b.id, b.secret));
      return json(res, 200, googleStatus());
    } catch (e) {
      return json(res, 400, { error: (e as Error).message });
    }
  }
  // The Copy buttons beside the sign-in ID: the ID and its secret, to use the same client somewhere else.
  if (p === "/api/google/client" && method === "GET") {
    const c = clientForCopy();
    return c ? json(res, 200, { id: c.id, secret: c.secret }) : json(res, 404, { error: "No sign-in ID is saved." });
  }
  if (p === "/api/google/client" && method === "DELETE") {
    await setClient(null);
    return json(res, 200, googleStatus());
  }
  if (p === "/api/google/gmail/signin" && method === "POST") {
    try {
      return json(res, 200, {
        url: await (async () => {
          const b = await body(req);
          return startGmailSignIn(b.drive === true, b.cloud === true);
        })(),
      });
    } catch (e) {
      return json(res, 400, { error: (e as Error).message });
    }
  }
  if (p === "/api/google/gmail/signout" && method === "POST") {
    await gmailSignOut(String((await body(req)).email || ""));
    return json(res, 200, googleStatus());
  }
  return false;
}
