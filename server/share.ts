// What the portal shares with the apps added to it, and only as far as the person granted it to each (Settings →
// Apps): its AI setup (API keys, Ollama's address, the other local model servers), so the app uses the portal's
// models instead of its own settings; and the Gmail accounts connected here, read with a token handed out for a while.
//
// Every request the portal passes on to an app's server (through the proxy, or its own calls) carries the portal's
// address and that app's own token. The app's server then asks the portal with the token. A token is new each time
// the portal starts, belongs to one app, and is only ever sent to that app's server: a web page, another program or
// another app can't use it to read the keys.
import crypto from "node:crypto";
import type { AppEntry } from "../shared/types";
import { KNOWN_LOCAL, isLocalUrl } from "./ai";
import { cloudAccount, driveAccount, gmailAccounts } from "./google";
import { sharedSearxng } from "./searxng";
import { readSettings } from "./store";

/** The API's port, set once it's listening (main.ts finds a free one). */
export const ports = { api: 0 };
const tokens = new Map<string, string>();
const tokenOf = (url: string) => tokens.get(url) || (tokens.set(url, crypto.randomUUID()), tokens.get(url)!);

/** Added to every request the portal passes on to the app at `url`. */
export const headersFor = (url: string) => ({
  "x-portal-url": `http://127.0.0.1:${ports.api}`,
  "x-portal-token": tokenOf(url),
});

/** The app a request's token belongs to (still added and switched on), or null. */
export function appOf(authorization: string | undefined): AppEntry | null {
  const token = /^Bearer (.+)$/.exec(authorization || "")?.[1];
  const url = token && [...tokens].find(([, t]) => t === token)?.[0];
  return (url && readSettings().apps.find((a) => a.url === url && a.enabled)) || null;
}

/** The levels as apps know them (docs/apps.md): the highest is "most". */
export const APP_LEVEL = { off: "off", low: "low", high: "high", xhigh: "most" } as const;

/** GET /api/share/ai, for an app's server: what this app was granted, nothing more. Local servers go as [name,
 *  address without /v1]. */
export function sharedAi(app: AppEntry) {
  const s = readSettings(),
    models = app.grants.models;
  return {
    name: s.theme.brand,
    grants: app.grants,
    gmail: app.grants.gmail
      ? gmailAccounts().map(({ email, expired }) => ({ email, ...(expired ? { expired } : {}) }))
      : [],
    // The Google account whose Drive the app may use (GET /api/share/drive-token hands out the token), if one is connected with it.
    drive: app.grants.drive && driveAccount() ? { email: driveAccount() } : null,
    // The Google account whose Cloud projects the app may read (GET /api/share/cloud-token hands out the token).
    cloud: app.grants.cloud && cloudAccount() ? { email: cloudAccount() } : null,
    // The SearXNG set up here (Settings → Web search), for any added app: { url }. POST /api/share/searxng/start starts it.
    searxng: sharedSearxng(),
    keys: models ? s.ai.keys : {},
    ollamaUrl: models ? s.ai.ollamaUrl : "",
    // Strata's address: the model it serves answers there over the OpenAI chat API. It is in localServers too, so an
    // app that only reads that list finds it.
    strataUrl: models ? s.ai.strataUrl : "",
    // How much Strata's model thinks (Settings → Local models): apps ask it for the same.
    strataThinking: models ? APP_LEVEL[s.ai.strataEffort] : "",
    localServers: models
      ? [
          ["Strata", s.ai.strataUrl],
          ...(s.ai.findLocal
            ? KNOWN_LOCAL.filter(([, , base]) => base !== s.ai.strataUrl).map(([, name, base]) => [name, base])
            : []),
          ...s.ai.servers
            .filter((x) => isLocalUrl(x.baseUrl) && !x.apiKey)
            .map((x) => [x.name, x.baseUrl.replace(/\/v1$/, "")]),
        ]
      : [],
  };
}
