// Addresses for the browser tabs of the code view (Previews/SiteView.tsx): what the person typed made into one, the
// name a tab shows, and links to this computer's own pages (a dev server's, in a terminal or a chat) that open in such
// a tab of the project in front instead of the browser.
import i18n from "i18next";

const LOCAL = /^(localhost|.+\.localhost|127\.\d+\.\d+\.\d+|\[::1\])$/;
const hostOf = (url: string) => {
  try {
    return new URL(url);
  } catch {
    return null;
  }
};
/** Whether it's a page on this computer. */
export const isLocal = (url: string) => LOCAL.test(hostOf(url)?.hostname || "");
/** Whether this page itself is open on the computer Archmarshal runs on (on a phone, "localhost" is the phone). */
export const hereToo = () => LOCAL.test(location.hostname);
/** Archmarshal's own address: it isn't shown inside itself. */
export const isOwn = (url: string) => {
  const u = hostOf(url);
  return !!u && (u.origin === location.origin || (isLocal(url) && hereToo() && u.port === location.port));
};

/** Whether anything answers there (what it answers can't be read, and needn't be). */
export const answers = (url: string) =>
  fetch(url, { mode: "no-cors", cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(5000) }).then(
    () => true,
    () => false,
  );

/** What was typed as an address: "5173" and ":5173" are ports here, a name without http:// is https unless it's here.
 *  Null: it isn't one. */
export function siteUrl(typed: string): string | null {
  const s = typed.trim();
  if (!s) return null;
  if (/^:?\d{2,5}(?=[/?#]|$)/.test(s)) return siteUrl(`http://localhost:${s.replace(/^:/, "")}`);
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`;
  const u = hostOf(withScheme);
  if (!u || !/^https?:$/.test(u.protocol) || /\s/.test(s)) return null;
  // (What a server says it listens on when it's on every address.)
  if (u.hostname === "0.0.0.0" || u.hostname === "[::]") u.hostname = "localhost";
  if (
    withScheme !== s &&
    (LOCAL.test(u.hostname) || /^\d+\.\d+\.\d+\.\d+$/.test(u.hostname) || !u.hostname.includes("."))
  )
    return u.href.replace(/^https:/, "http:");
  return u.href;
}
export const siteName = (url: string) => hostOf(url)?.host || i18n.t("code:site.name");

/** The code views that can open one; the one in sight takes it. */
interface Opener {
  el: () => HTMLElement | null;
  open: (url: string) => void;
}
const openers = new Set<Opener>();
/** Opens a page of this computer in a browser tab of the project in front; false: there's none, or it isn't such a page. */
export function openSiteHere(address: string): boolean {
  const url = siteUrl(address);
  if (!url || !isLocal(url) || !hereToo() || isOwn(url)) return false;
  const to = [...openers].find((o) => o.el()?.offsetParent);
  to?.open(url);
  return !!to;
}
// (A plain click only: with Ctrl or the middle button it goes to the browser, as links do. Heard on the window, before
// links.ts sends it there.)
const clicked = (e: MouseEvent) => {
  if (e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  const a = (e.target as Element | null)?.closest?.("a[href]");
  if (!a || a.hasAttribute("download") || a.closest(".cs-web-bar")) return;
  if (openSiteHere((a as HTMLAnchorElement).href)) {
    e.preventDefault();
    e.stopPropagation();
  }
};
export function giveSites(o: Opener) {
  if (!openers.size) addEventListener("click", clicked, true);
  openers.add(o);
  return () => {
    openers.delete(o);
    if (!openers.size) removeEventListener("click", clicked, true);
  };
}
