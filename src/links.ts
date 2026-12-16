// Links to other sites, in the installed app's window: that window is Edge (or Chrome) in app mode with a profile of
// its own, so a link or window.open there opened a pop-up of that profile, where none of the person's accounts are
// signed in (Google's sign-in asked for every account again). There they go to the default browser instead, through
// the server (POST /api/desktop/open), as they do in the dev copy, which runs in a tab of that browser. An app's page
// hands its own links over too ({ type: "portal-link", url }, added by server/proxy.ts in the installed app).
import { api, post } from "./api";

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/;
let toBrowser = false;

/** The address when it's an http or https link away from this page, else null. */
function outside(u: unknown): string | null {
  if (u == null) return null;
  try { const x = new URL(String(u), location.href); return /^https?:$/.test(x.protocol) && x.origin !== location.origin ? x.href : null; } catch { return null; }
}

function openOutside(href: string, open: typeof window.open) {
  if (!toBrowser) { open(href, "_blank", "noopener,noreferrer"); return; }
  post("/api/desktop/open", { url: href }).catch(() => open(href, "_blank", "noopener,noreferrer"));
}

export function startLinks() {
  const open = window.open.bind(window);
  // An app's page (any frame of this page) handing over its link: opened as this page opens its own.
  addEventListener("message", (e) => {
    if (e.data?.type !== "portal-link") return;
    if (![...document.querySelectorAll("iframe")].some((f) => f.contentWindow === e.source)) return;
    const href = outside(e.data.url);
    if (href) openOutside(href, open);
  });
  // Only the installed app's own window, on this computer (a phone's browser opens links as it always does).
  if (!LOCAL.test(location.hostname)) return;
  void api<{ packaged: boolean }>("/api/desktop").then((s) => {
    if (!s.packaged) return;
    toBrowser = true;
    window.open = ((u?: string | URL, ...rest: unknown[]) => {
      const href = outside(u);
      if (href) { openOutside(href, open); return null; }
      return open(u, ...(rest as [string?, string?]));
    }) as typeof window.open;
    document.addEventListener("click", (e) => {
      if (e.button !== 0) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.hasAttribute("download")) return;
      const href = outside(a.href);
      if (!href) return;
      e.preventDefault();
      openOutside(href, open);
    }, true);
    // (A middle click comes as auxclick, not click.)
    document.addEventListener("auxclick", (e) => {
      if (e.button !== 1) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      const href = a && !a.hasAttribute("download") ? outside(a.href) : null;
      if (!href) return;
      e.preventDefault();
      openOutside(href, open);
    }, true);
  }).catch(() => {});
}
