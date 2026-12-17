// Where a model server is, from its address: on this computer, on the person's own network (another computer of theirs:
// a Raspberry Pi, a desktop with a graphics card, a machine reached over Tailscale), or online (a service on the
// internet). Used by the server (server/ai.ts) to decide what a model may be sent and how long to wait for it, and by the
// page to put a server in the right list. docs/models-on-other-computers.md says how to set one up.

/** "here": this computer. "network": another computer of the person's (Archmarshal never starts it; it's used when it
 *  answers). "online": a service on the internet. */
export type ModelPlace = "here" | "network" | "online";

/** What a server on another computer speaks: Ollama's own API, or the OpenAI chat API (llama.cpp's server, LM Studio,
 *  vLLM, a gateway…). */
export type ServerKind = "ollama" | "openai";

/** The host of an address ("" when it isn't one), lower case, without the brackets of an IPv6 address. */
export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, "");
  } catch {
    return "";
  }
}

function ipv4(host: string): number[] | null {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return null;
  const n = m.slice(1).map(Number);
  return n.every((x) => x <= 255) ? n : null;
}

/** Where a host is: loopback is this computer; private, link-local and Tailscale addresses and local names are the
 *  person's network; anything else is online. */
export function placeOfHost(host: string): ModelPlace {
  const h = host
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");
  if (!h) return "online";
  if (h === "localhost" || h.endsWith(".localhost") || h === "::1" || h === "0:0:0:0:0:0:0:1") return "here";
  const v4 = ipv4(h) || (h.startsWith("::ffff:") ? ipv4(h.slice(7)) : null);
  if (v4) {
    const [a, b] = v4;
    if (a === 127) return "here";
    if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return "network";
    if (a === 169 && b === 254) return "network";
    // (Tailscale hands out 100.64.0.0/10: the person's own machines, wherever they are.)
    if (a === 100 && b >= 64 && b <= 127) return "network";
    return "online";
  }
  if (h.includes(":")) {
    // IPv6: unique-local fc00::/7 and link-local fe80::/10.
    if (/^f[cd][0-9a-f]{0,2}:/.test(h)) return "network";
    if (/^fe[89ab][0-9a-f]?:/.test(h)) return "network";
    return "online";
  }
  if (!h.includes(".")) return "network";
  if (/\.(local|lan|home\.arpa|internal|ts\.net)$/.test(h)) return "network";
  return "online";
}

export const placeOfUrl = (url: string): ModelPlace => placeOfHost(hostOf(url));

/** An address as it was typed ("raspberrypi.local", "192.168.1.50:11434", "http://pi:8080/v1/") made into the root
 *  of the server ("http://raspberrypi.local", "http://192.168.1.50:11434", "http://pi:8080"), and the path typed after
 *  it when that is more than "/v1" (a gateway's "/api/openai/v1"). null: it isn't an address. */
export function looseAddress(typed: string): { root: string; path: string } | null {
  let s = String(typed || "").trim();
  if (!s || /\s/.test(s)) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = `http://${s}`;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (!u.hostname) return null;
  const root = `${u.protocol}//${u.host}`;
  let path = u.pathname.replace(/\/+$/, "");
  // (What the person may have copied from the server's own page: its API's place, not part of where it is.)
  path = path.replace(/\/(chat\/completions|models|api\/tags|api\/chat)$/, "");
  if (path === "/v1" || path === "/api") path = "";
  return { root, path };
}

/** The address a server is asked at, by what it speaks: Ollama at its root, an OpenAI-compatible one at ".../v1" (or
 *  the path that was typed, for a gateway). */
export function baseFor(kind: ServerKind, a: { root: string; path: string }): string {
  if (kind === "ollama") return a.root + a.path;
  return a.root + (a.path ? (/\/v\d+$/.test(a.path) ? a.path : `${a.path}/v1`) : "/v1");
}

/** A key over plain http to a place that isn't the person's own: worth a warning (not a stop). */
export const keyInTheOpen = (url: string, hasKey: boolean) =>
  hasKey && /^http:/i.test(url) && placeOfUrl(url) === "online";

/** Where a server added by hand is: as the person said ("this is my own computer", or not), else as its address
 *  shows. An address on this computer stays "here" whatever was said. */
export function placeOfServer(s: { baseUrl: string; own?: boolean }): ModelPlace {
  const at = placeOfUrl(s.baseUrl);
  if (at === "here") return "here";
  return s.own === true ? "network" : s.own === false ? "online" : at;
}
