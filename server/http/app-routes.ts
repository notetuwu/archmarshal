// The apps (/api/apps/…): the list, checking, the catalog, finding, starting and restarting one; and a card's button
// calling a tool (/api/action).
import type { ActionRef, AppInfo } from "../../shared/types";
import { handleCatalog } from "../apps/catalog";
import { findApps, startApp } from "../apps/launch";
import { liveApps, manifestOf, restartApp } from "../apps/registry";
import { runAction, screenOf } from "../chat";
import { proxyPort } from "../proxy";
import { readSettings } from "../store";
import { type Req, type Res, body, json } from "./respond";

/** The apps as the page lists them; an app with a page gets the address it's shown at (its own proxy port). */
async function appInfos(req: Req): Promise<AppInfo[]> {
  const host = (req.headers.host || "localhost").replace(/:\d+$/, "");
  return Promise.all(
    (await liveApps()).map(async (a): Promise<AppInfo> => {
      const proxy = a.url && a.enabled ? `http://${host}:${await proxyPort(a.url)}` : "";
      return {
        id: a.id,
        name: a.name,
        description: a.description,
        icon: a.icon,
        url: a.url,
        builtIn: a.builtIn,
        enabled: a.enabled,
        running: a.running,
        problem: a.problem,
        version: a.version,
        frameUrl: proxy && a.page ? proxy + a.page : "",
        proxy,
        launch: a.launch,
        tools: a.tools.map((t) => ({ name: t.name, description: t.description, hidden: t.hidden })),
        wants: a.wants,
        examples: a.examples,
        restart: a.restart,
        grants: a.grants,
      };
    }),
  );
}

export async function appRoutes(req: Req, res: Res, url: URL): Promise<boolean> {
  const { method } = req,
    p = url.pathname;
  // The apps: the ones added by address (asked for their manifest) and the ones that are part of the portal.
  if (p === "/api/apps" && method === "GET") return json(res, 200, await appInfos(req));
  // Before an app is added: who answers at that address, and what it would like to be given.
  if (p === "/api/apps/check" && method === "POST") {
    const at = String((await body(req)).url || "")
      .trim()
      .replace(/\/+$/, "");
    if (!/^https?:\/\/[^\s/]+(:\d+)?$/.test(at))
      return json(res, 400, { error: "An address looks like http://127.0.0.1:5173 (no path after it)." });
    const { manifest, problem } = await manifestOf(at, true);
    return json(res, 200, {
      url: at,
      manifest,
      problem,
      local: /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(at),
    });
  }
  // The apps the portal knows where to get (their GitHub repositories): installing and updating one.
  if (p === "/api/apps/catalog" || p.startsWith("/api/apps/catalog/")) {
    await handleCatalog(method || "GET", p, method === "GET" ? null : await body(req), (status, b) =>
      json(res, status, b),
    );
    return true;
  }
  // "Look for running apps": what answers as an app on this computer and isn't in the list yet.
  if (p === "/api/apps/find" && method === "GET") return json(res, 200, await findApps());
  // The Start button: an app that isn't running is started the way its entry says (hidden), and waited for.
  if (p === "/api/apps/start" && method === "POST") {
    const at = String((await body(req)).url || ""),
      entry = readSettings().apps.find((a) => a.url === at);
    if (!entry) return json(res, 400, { error: "No such app." });
    try {
      return json(res, 200, await startApp(entry));
    } catch (e) {
      return json(res, 502, { error: (e as Error).message });
    }
  }
  // The Restart button: the app is asked to restart itself (it may build first, so this can take a while), then
  // waited for until it answers again.
  if (p === "/api/apps/restart" && method === "POST") {
    const at = String((await body(req)).url || ""),
      app = (await liveApps()).find((a) => !a.builtIn && a.url === at);
    if (!app?.restart) return json(res, 400, { error: "This app can't be restarted from here." });
    try {
      return json(res, 200, await restartApp(app.url, app.name));
    } catch (e) {
      return json(res, 502, { error: (e as Error).message });
    }
  }
  // A button on a card that calls a tool directly (Apply, Accept).
  if (p === "/api/action" && method === "POST") {
    const b = await body(req);
    try {
      return json(res, 200, await runAction(b as ActionRef, String(b.model || ""), screenOf(b)));
    } catch (e) {
      return json(res, 400, { error: (e as Error).message });
    }
  }
  return false;
}
