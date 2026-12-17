// What an added app's server may ask of the portal (/api/share/…): the AI setup, models, tokens for Gmail, Drive and
// Google Cloud, web search, and what it's busy with.
import { liveApps } from "../apps/registry";
import { SignedOut, cloudAccount, driveAccount, gmailToken } from "../google";
import { ensureSearxng, searxngUrl } from "../searxng";
import { LocalBusy, chatForApp, modelsForApp, readyRequest } from "../local";
import { APP_LEVEL, appOf, sharedAi } from "../share";
import { activityEvents, report } from "../activity";
import { readSettings, writeSettings } from "../store";
import { type Req, type Res, body, json } from "./respond";

export async function shareRoutes(req: Req, res: Res, url: URL): Promise<boolean> {
  const { method } = req,
    p = url.pathname;
  // For an added app's server (share.ts): what that app was granted of the AI setup, keys included. Never for a
  // page (a browser's request has an Origin or no token).
  if (p === "/api/share/ai" && method === "GET") {
    const app = req.headers.origin ? null : appOf(req.headers.authorization);
    return app ? json(res, 200, sharedAi(app)) : json(res, 403, { error: "Not for you." });
  }
  // The models for an app that was granted them (local.ts): the list the chat's own menu has, asking before it uses one
  // on this computer (a second is never loaded beside the one that is: 409), and an answer asked through here.
  if (p === "/api/share/models" || p === "/api/share/ready" || p === "/api/share/chat" || p === "/api/share/thinking") {
    const app = req.headers.origin ? null : appOf(req.headers.authorization);
    if (!app?.grants.models) return json(res, 403, { error: "This app wasn't given the AI models (Settings → Apps)." });
    if (p === "/api/share/models" && method === "GET") return json(res, 200, await modelsForApp());
    // How much the models think, picked in an app's own chat: the one setting, for every chat and app.
    if (p === "/api/share/thinking" && method === "PUT") {
      const want = (await body(req))?.level,
        level = Object.entries(APP_LEVEL).find(([, v]) => v === want)?.[0];
      if (!level) return json(res, 400, { error: "Give a level: off, low, high or most." });
      writeSettings({ ai: { strataEffort: level } });
      return json(res, 200, { thinking: want });
    }
    if (method !== "POST") return json(res, 404, { error: "Not found" });
    const gone = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) gone.abort();
    });
    try {
      const b = await body(req);
      if (p === "/api/share/chat") return json(res, 200, await chatForApp(b, gone.signal));
      await readyRequest(b, gone.signal);
      return json(res, 200, { ok: true });
    } catch (e) {
      return json(res, e instanceof LocalBusy ? 409 : 502, { error: (e as Error).message });
    }
  }
  // The same, for mail: a token that reads one connected Gmail account for the next hour or so (never the sign-in).
  if (p === "/api/share/gmail-token" && method === "GET") {
    const app = req.headers.origin ? null : appOf(req.headers.authorization);
    if (!app?.grants.gmail) return json(res, 403, { error: "This app wasn't given Gmail (Settings → Apps)." });
    // (A token that can only read, whatever the account is connected for here.)
    try {
      return json(res, 200, await gmailToken(url.searchParams.get("email") || "", "read"));
    } catch (e) {
      return json(res, e instanceof SignedOut ? 401 : 502, { error: (e as Error).message });
    }
  }
  // And for Google Drive: a token for the account connected with Drive, which can use Drive and nothing else.
  if (p === "/api/share/drive-token" && method === "GET") {
    const app = req.headers.origin ? null : appOf(req.headers.authorization);
    if (!app?.grants.drive) return json(res, 403, { error: "This app wasn't given Google Drive (Settings → Apps)." });
    if (!driveAccount())
      return json(res, 401, {
        error: `No Google account is connected with Drive (${readSettings().theme.brand}'s Settings → Accounts).`,
      });
    try {
      return json(res, 200, { ...(await gmailToken(driveAccount(), "drive")), email: driveAccount() });
    } catch (e) {
      return json(res, e instanceof SignedOut ? 401 : 502, { error: (e as Error).message });
    }
  }
  // And web search: an app that found the SearXNG set up here not answering (Docker closed, after a restart of the
  // computer) asks for it to be started, and waits for it.
  // What an app's server is busy with, for the ring in the sidebar and the island at the top (shared/activity.ts).
  if (p === "/api/share/activity" && method === "POST") {
    const entry = req.headers.origin ? null : appOf(req.headers.authorization);
    if (!entry) return json(res, 403, { error: "Not for you." });
    const app = (await liveApps()).find((a) => !a.builtIn && a.url === entry.url);
    if (!app) return json(res, 404, { error: "That app isn't added here." });
    return report(app.id, await body(req))
      ? json(res, 200, { ok: true })
      : json(res, 400, {
          error: 'Give a `label` (and optionally `progress` 0–1, `detail`, `state`, `id`), or `state: "clear"`.',
        });
  }
  // The same, for the portal's own page, as it changes.
  if (p === "/api/activity/events" && method === "GET") {
    activityEvents(req, res);
    return true;
  }
  if (p === "/api/share/searxng/start" && method === "POST") {
    if (req.headers.origin || !appOf(req.headers.authorization)) return json(res, 403, { error: "Not for you." });
    const ok = await ensureSearxng();
    return json(
      res,
      ok ? 200 : 503,
      ok
        ? { ok, url: searxngUrl() }
        : {
            error: searxngUrl()
              ? "SearXNG couldn't be started (is Docker installed and able to run?)."
              : "SearXNG isn't set up here (Settings → Web search).",
          },
    );
  }
  // And for a Gemini key's exact limits: a token that reads (never changes) the Google Cloud projects of the account
  // connected with that, and nothing else.
  if (p === "/api/share/cloud-token" && method === "GET") {
    const app = req.headers.origin ? null : appOf(req.headers.authorization);
    if (!app?.grants.cloud)
      return json(res, 403, { error: "This app wasn't given your Google Cloud projects (Settings → Apps)." });
    if (!cloudAccount())
      return json(res, 401, {
        error: `No Google account is connected with access to its Google Cloud projects (${readSettings().theme.brand}'s Settings → Accounts).`,
      });
    try {
      return json(res, 200, { ...(await gmailToken(cloudAccount(), "cloud")), email: cloudAccount() });
    } catch (e) {
      return json(res, e instanceof SignedOut ? 401 : 502, { error: (e as Error).message });
    }
  }
  return false;
}
