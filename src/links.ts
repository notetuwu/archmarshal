// Links to other sites, in the installed app's window: that window is Edge (or Chrome) in app mode with a profile of
// its own, so a link or window.open there opened a pop-up of that profile, where none of the person's accounts are
// signed in (Google's sign-in asked for every account again). There they go to the default browser instead, through
// the server (POST /api/desktop/open), as they do in the dev copy, which runs in a tab of that browser. An app's page
// hands its own links over too ({ type: "portal-link", url }, added by server/proxy.ts in the installed app).
//
// A frame's clicks stay in the frame, so each kind has its way out: an email's (Mail) is of this page's origin there and
// runs no script, so its clicks are heard from here (hearFrame); a previewed web page's says them itself (portal-link,
// code/Previews.tsx).
import { api, post } from "./api";

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/;
let toBrowser = false;
/** Whether links leave for the default browser: the installed app's window on this computer. */
export const linksLeave = () => toBrowser;

/** The address when it's an http or https link, away from this page (or `anew`: opened in a window of its own). */
function outside(u: unknown, anew = false, base = location.href): string | null {
  if (u == null) return null;
  try {
    const x = new URL(String(u), base);
    return /^https?:$/.test(x.protocol) && (anew || x.origin !== location.origin) ? x.href : null;
  } catch {
    return null;
  }
}

function openOutside(href: string, open: typeof window.open) {
  if (!toBrowser) {
    open(href, "_blank", "noopener,noreferrer");
    return;
  }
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
  void api<{ packaged: boolean }>("/api/desktop")
    .then((s) => {
      if (!s.packaged) return;
      toBrowser = true;
      window.open = ((u?: string | URL, ...rest: unknown[]) => {
        const href = outside(u);
        if (href) {
          openOutside(href, open);
          return null;
        }
        return open(u, ...(rest as [string?, string?]));
      }) as typeof window.open;
      // A click on a link (an image map's and a drawing's too), by any button or key that follows it.
      const clicked = (e: MouseEvent) => {
        if (e.button !== 0 && e.button !== 1) return;
        const a = (e.target as Element | null)?.closest?.("a, area"),
          to = a && (a.getAttribute("href") ?? a.getAttribute("xlink:href"));
        if (!a || to == null || a.hasAttribute("download")) return;
        const target =
          a.getAttribute("target") || a.ownerDocument.querySelector("base[target]")?.getAttribute("target") || "";
        const href = outside(
          to,
          e.button === 1 || e.ctrlKey || e.metaKey || e.shiftKey || target === "_blank",
          a.ownerDocument.baseURI,
        );
        if (!href) return;
        e.preventDefault();
        openOutside(href, open);
      };
      const heard = new WeakSet<Document>();
      const hear = (d: Document | null | undefined) => {
        if (!d || heard.has(d)) return;
        heard.add(d);
        d.addEventListener("click", clicked, true);
        // (A middle click comes as auxclick, not click.)
        d.addEventListener("auxclick", clicked, true);
      };
      hear(document);
      // A frame this page may look into (an email): once it has loaded, and already when the pointer gets there or it's
      // focused, as an email's pictures can take long to load. One it may not look into has no document here.
      const hearFrame = (e: Event) => {
        if (e.target instanceof HTMLIFrameElement) hear(e.target.contentDocument);
      };
      for (const on of ["load", "pointerover", "focusin"]) document.addEventListener(on, hearFrame, true);
    })
    .catch(() => {});
}
