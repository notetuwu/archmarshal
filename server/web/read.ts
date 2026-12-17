// Reading a page on the internet as plain text. Only public addresses are opened (each redirect is checked too), so a
// page, or a model misled by one, can't make the portal read something on this computer or the home network.
import dns from "node:dns/promises";
import net from "node:net";
import { extract } from "./extract";
import { type Page, siteOf, within } from "./types";

/** An address on this computer or a private network (never opened for a page). */
function isPrivate(ip: string) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }
  const v = ip.toLowerCase();
  if (v.startsWith("::ffff:")) return isPrivate(v.slice(7));
  return v === "::" || v === "::1" || /^f[cd]/.test(v) || /^fe[89ab]/.test(v);
}
async function checkPublic(u: URL) {
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("Only http and https pages can be read.");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  const ips = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true }).catch(() => [])).map((a) => a.address);
  if (!ips.length) throw new Error(`${host} wasn't found.`);
  if (host === "localhost" || ips.some(isPrivate))
    throw new Error("That address is on this computer or the home network: only pages on the internet are read.");
}

const MAX_BYTES = 2_000_000;

/** Opens a page on the internet and returns what it says as plain text. Throws (in words for the person) when it
 *  can't be opened, isn't text, or has nothing to read without running its scripts. */
export async function readPage(address: string, signal: AbortSignal): Promise<Page> {
  let u: URL;
  try {
    u = new URL(address);
  } catch {
    throw new Error("That isn't a web address.");
  }
  const stop = within(signal, 20_000);
  let res: Response | null = null;
  try {
    // (Redirects are followed by hand, so each address on the way is checked too.)
    for (let hop = 0, again = true; hop < 6; hop++) {
      await checkPublic(u);
      res = await fetch(u, {
        signal: stop,
        redirect: "manual",
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5",
          "Accept-Language": "en,de;q=0.8,*;q=0.5",
        },
      });
      // "Too many requests right now" (several pages of one site read at once): once more, after a moment.
      if ((res.status === 429 || res.status === 503) && again) {
        again = false;
        await res.body?.cancel().catch(() => {});
        await new Promise<void>((done, fail) => {
          const t = setTimeout(done, 2500);
          stop.addEventListener(
            "abort",
            () => {
              clearTimeout(t);
              fail(stop.reason);
            },
            { once: true },
          );
        });
        continue;
      }
      const to = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
      if (!to) break;
      await res.body?.cancel().catch(() => {});
      u = new URL(to, u);
      res = null;
    }
    if (!res) throw new Error("The page keeps redirecting.");
    if (!res.ok)
      throw new Error(
        `The site answered ${res.status}${res.status === 403 || res.status === 401 || res.status === 429 ? " (it doesn't let programs read it)" : ""}.`,
      );
    const type = (res.headers.get("content-type") || "").toLowerCase();
    if (type && !/text\/|xhtml|xml/.test(type)) throw new Error(`It isn't a page of text (${type.split(";")[0]}).`);
    const reader = res.body!.getReader(),
      chunks: Uint8Array[] = [];
    for (let size = 0; size < MAX_BYTES;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
    }
    await reader.cancel().catch(() => {});
    const bytes = Buffer.concat(chunks);
    const charset =
      type.match(/charset=["']?([\w-]+)/)?.[1] ||
      bytes
        .subarray(0, 2000)
        .toString("latin1")
        .match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] ||
      "utf-8";
    let raw: string;
    try {
      raw = new TextDecoder(charset).decode(bytes);
    } catch {
      raw = bytes.toString("utf8");
    }
    const got = /text\/plain/.test(type)
      ? ({ title: "", text: raw.trim() } as ReturnType<typeof extract>)
      : extract(raw);
    if (got.text.length < 200)
      throw new Error("The page has almost no text (it may only show something once its scripts run).");
    return {
      url: u.href,
      site: siteOf(u.href),
      title: got.title || siteOf(u.href),
      ...(got.date ? { date: got.date } : {}),
      text: got.text,
    };
  } catch (e) {
    if (signal.aborted) throw e;
    const msg = (e as Error).message || "";
    throw new Error(
      (e as Error).name === "TimeoutError" || /aborted|timeout/i.test(msg)
        ? "The site took too long to answer."
        : /fetch failed/i.test(msg)
          ? "The site couldn't be reached."
          : msg,
    );
  }
}
