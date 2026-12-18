// Added apps' manifests: asked for every few seconds, and what each last said kept across restarts (data/cache/apps.json),
// so an app that isn't running still shows in the sidebar.
import fs from "node:fs";
import path from "node:path";
import { type Manifest, cleanManifest } from "../../shared/protocol";
import { headersFor } from "../share";
import { DATA } from "../store";

const seen = new Map<string, { at: number; manifest: Manifest | null; problem: string }>();

// What each app last said about itself, kept across restarts: an app that isn't running still has its name, its icon
// and its page, so it stays in the sidebar and can be started from there.
const KNOWN_FILE = path.join(DATA, "cache", "apps.json");
let known: Record<string, Manifest> | null = null;
export function lastKnown(url: string): Manifest | null {
  if (!known) {
    try {
      known = JSON.parse(fs.readFileSync(KNOWN_FILE, "utf8")) || {};
    } catch {
      known = {};
    }
  }
  return cleanManifest(known![url]);
}
function remember(url: string, m: Manifest) {
  const { tools: _tools, ...rest } = m,
    now = JSON.stringify(rest);
  if (lastKnown(url) && JSON.stringify(known![url]) === now) return;
  known![url] = JSON.parse(now);
  try {
    fs.mkdirSync(path.dirname(KNOWN_FILE), { recursive: true });
    fs.writeFileSync(KNOWN_FILE, JSON.stringify(known));
  } catch {
    /* remembered until the portal ends */
  }
}
/** An app stopped answering (its page couldn't be reached): it's asked again at once, not after the usual wait. */
export const forget = (url: string) => {
  seen.delete(url);
};

/** An app's manifest, asked for again every few seconds (so one that was just started, or updated, shows up). */
export async function manifestOf(url: string, fresh = false): Promise<{ manifest: Manifest | null; problem: string }> {
  const hit = seen.get(url);
  // (One that didn't answer is asked again sooner: it may be starting, and "not there" comes back at once.)
  if (hit && !fresh && Date.now() - hit.at < (hit.manifest ? 5000 : 700)) return hit;
  let out: { manifest: Manifest | null; problem: string };
  try {
    const res = await fetch(`${url}/api/portal/manifest`, {
      headers: headersFor(url),
      signal: AbortSignal.timeout(2500),
    });
    const m = res.ok ? cleanManifest(await res.json().catch(() => null)) : null;
    if (m) remember(url, m);
    out = m
      ? { manifest: m, problem: "" }
      : {
          manifest: null,
          problem: "running, but it doesn't speak the app protocol (an older version? update or restart it)",
        };
  } catch {
    out = { manifest: null, problem: "not running at this address" };
  }
  seen.set(url, { at: Date.now(), ...out });
  return out;
}
