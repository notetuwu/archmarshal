// An app's page as the portal embeds it: for each added app, a local port of its own that passes everything on to
// the app, with the portal's address and the app's token added to each request (so the app can use what it was
// granted, see share.ts) and two small things added to its page: `window.__PORTAL__` (the portal's name, and dark or
// light), which is how the page knows it is inside a portal, and a stylesheet with the portal's colours and font as
// CSS variables (shared/protocol.ts). The app does the rest itself. Opened at its own address it gets none of this.
// Each app has its own port, so one app's page can't read another's.
import http from "node:http";
import { appThemeCss } from "../shared/theme";
import { startApp } from "./apps/launch";
import { forget } from "./apps/registry";
import { PACKAGED } from "./desktop";
import { isLocalHost } from "./remote";
import { headersFor } from "./share";
import { readSettings } from "./store";

/** In the installed app's window, the app's outside links (window.open, a link to another site) are handed to the
 *  portal's page, which opens them in the default browser (desktop.ts): not in a pop-up of the window's own Edge
 *  profile, where none of the person's accounts are signed in. */
const LINKS =
  `<script>(function(){function out(u){try{var x=new URL(u,document.baseURI);return /^https?:$/.test(x.protocol)&&x.origin!==location.origin?x.href:null}catch(e){return null}}` +
  `function go(h){parent.postMessage({type:"portal-link",url:h},"*")}var o=window.open;` +
  `window.open=function(u){var h=u?out(String(u)):null;if(h){go(h);return null}return o.apply(window,arguments)};` +
  `["click","auxclick"].forEach(function(n){document.addEventListener(n,function(e){if(e.button>1)return;var a=e.target&&e.target.closest&&e.target.closest("a[href],area[href]");` +
  `if(!a||a.hasAttribute("download"))return;var h=out(a.getAttribute("href"));if(!h)return;e.preventDefault();go(h)},true)})})();</script>`;

/** The page shown in place of an app that doesn't answer. `starting`: the portal knows how to start it and is doing so.
 *  Either way the page looks again by itself and shows the app as soon as it's there. */
const down = (target: string, starting: boolean) => `<!doctype html><meta charset="utf-8"><title>Not running</title>
<style>${appThemeCss(readSettings().theme)} body { margin: 0; height: 100vh; display: grid; place-items: center; background: var(--bg); color: var(--ink); font: 14px/1.5 system-ui, sans-serif; }
div { max-width: 420px; text-align: center; } p { color: var(--muted); } button { font: inherit; height: 36px; padding: 0 16px; border: 0; border-radius: var(--radius); background: var(--accent); color: var(--accent-ink); font-weight: 600; cursor: pointer; }</style>
<div data-portal-down>${starting ? `<h2>Starting…</h2><p>It wasn't running, so ${readSettings().theme.brand} is starting it. It shows here as soon as it answers.</p>` : `<h2>This app isn't running</h2><p>${readSettings().theme.brand} looks for it at ${target}. Start it the way you usually do: this page shows it as soon as it's there. (Settings → Apps changes the address, and how it's started.)</p><button onclick="location.reload()">Try again</button>`}</div>
<script>setInterval(function () { fetch(location.href, { cache: "no-store", headers: { Accept: "text/html" } }).then(function (r) { return r.text(); }).then(function (t) { if (t.indexOf("data-portal-down") < 0) location.reload(); }).catch(function () {}); }, ${starting ? 250 : 1000});</script>`;

function proxyFor(appUrl: string) {
  return http.createServer((req, res) => {
    const target = new URL(appUrl),
      path = req.url || "/";
    // This only answers this computer's own pages: another website can't reach the app through it (the request's
    // origin is replaced below, so the app's own check wouldn't catch it).
    const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/,
      origin = req.headers.origin;
    if (!isLocalHost(req) || (origin && !local.test(origin.replace(/^https?:\/\//, "")))) {
      res.writeHead(403, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ error: "This only answers on this computer." }));
    }
    // (What looks like a page: asked for as one, or the usual addresses of one.)
    const page =
      req.method === "GET" &&
      (String(req.headers.accept || "").includes("text/html") || path === "/" || path.startsWith("/?"));
    const headers: http.OutgoingHttpHeaders = { ...req.headers, host: target.host, ...headersFor(appUrl) };
    if (headers.origin) headers.origin = target.origin;
    if (headers.referer) delete headers.referer;
    if (page) delete headers["accept-encoding"];
    const up = http.request(
      { hostname: target.hostname, port: target.port || 80, path, method: req.method, headers },
      (back) => {
        if (page && String(back.headers["content-type"] || "").includes("text/html")) {
          const chunks: Buffer[] = [];
          back.on("data", (c) => chunks.push(c));
          back.on("end", () => {
            const theme = readSettings().theme;
            const grants = readSettings().apps.find((a) => a.url === appUrl)?.grants || {
              models: false,
              gmail: false,
              drive: false,
              cloud: false,
            };
            const info = JSON.stringify({ name: theme.brand, scheme: theme.scheme, grants }).replace(/</g, "\\u003c");
            const html = Buffer.concat(chunks)
              .toString("utf8")
              .replace(
                /<head([^>]*)>/i,
                (m) => `${m}<script>window.__PORTAL__=${info};</script>${PACKAGED ? LINKS : ""}`,
              )
              .replace(/<\/head>/i, `<style id="portal-theme">${appThemeCss(theme)}</style></head>`);
            const {
              "content-length": _len,
              "x-frame-options": _xfo,
              "content-security-policy": _csp,
              ...rest
            } = back.headers;
            res.writeHead(back.statusCode || 200, { ...rest, "cache-control": "no-store" });
            res.end(html);
          });
          return;
        }
        res.writeHead(back.statusCode || 502, back.headers);
        back.pipe(res);
      },
    );
    up.on("error", () => {
      if (res.headersSent) return res.destroy();
      // It doesn't answer: the list of apps says so at once, and one the portal knows how to start is started.
      forget(appUrl);
      const entry = readSettings().apps.find((a) => a.url === appUrl),
        starting = !!(page && entry?.enabled && entry.start?.command);
      if (starting) startApp(entry!).catch(() => {});
      res.writeHead(page ? 200 : 502, {
        "Content-Type": page ? "text/html; charset=utf-8" : "application/json",
        "Cache-Control": "no-store",
      });
      res.end(page ? down(target.origin, starting) : JSON.stringify({ error: "The app isn't running." }));
    });
    // The page went away (Cancel): the app's request stops too.
    res.on("close", () => {
      if (!res.writableEnded) up.destroy();
    });
    req.pipe(up);
  });
}

const running = new Map<string, { server: http.Server; port: Promise<number> }>();
let from = 0,
  queue: Promise<unknown> = Promise.resolve();

/** The port an app's page is shown through; its proxy is started the first time it's asked for. One is started at a
 *  time (two apps asked for at once must not be given the same port), and each takes the next port that's free. */
export function proxyPort(appUrl: string): Promise<number> {
  const have = running.get(appUrl);
  if (have) return have.port;
  const server = proxyFor(appUrl);
  const port = (queue = queue.then(
    () =>
      new Promise<number>((resolve, reject) => {
        const first = from;
        const attempt = (p: number) => {
          const failed = (e: NodeJS.ErrnoException) =>
            e.code === "EADDRINUSE" && p < first + 300 ? attempt(p + 1) : reject(e);
          server.once("error", failed);
          server.listen({ port: p, host: "127.0.0.1", exclusive: true }, () => {
            server.off("error", failed);
            from = p + 1;
            taken.add(p);
            resolve(p);
          });
        };
        attempt(first);
      }),
  )) as Promise<number>;
  queue = port.catch(() => {});
  running.set(appUrl, { server, port });
  return port;
}
/** The ports the apps' pages are shown through (so a search for running apps doesn't take them for apps). */
export const proxyPorts = (): ReadonlySet<number> => taken;
const taken = new Set<number>();
/** Where the app ports start (main.ts: after the API's). An app taken out of the settings loses its port. */
export function startProxies(first: number) {
  from = first;
}
export function dropProxy(appUrl: string) {
  const p = running.get(appUrl);
  if (p) {
    p.server.close();
    p.server.closeAllConnections?.();
    running.delete(appUrl);
  }
}
