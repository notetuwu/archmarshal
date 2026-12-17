// The apps the portal knows: the ones added by their address (Settings → Apps), which speak the app protocol
// (shared/protocol.ts), and the ones that are part of the portal. An added app is asked for its manifest; its tools
// are then called over HTTP, with the portal's address and that app's own token on every request (share.ts).
import { type Card, type Manifest, type ToolLine, type ToolResult, cleanManifest } from "../../shared/protocol";
import type { AppEntry } from "../../shared/types";
import { lines } from "../ai";
import { headersFor } from "../share";
import fs from "node:fs";
import path from "node:path";
import { DATA, readSettings } from "../store";
import type { LiveApp, LiveTool, RunContext } from "./app";
import { mailApp } from "./mail";
import { driveApp } from "./drive";
import { skillsApp } from "./skills";
import { webApp } from "./web";

const seen = new Map<string, { at: number; manifest: Manifest | null; problem: string }>();

// What each app last said about itself, kept across restarts: an app that isn't running still has its name, its icon
// and its page, so it stays in the sidebar and can be started from there.
const KNOWN_FILE = path.join(DATA, "cache", "apps.json");
let known: Record<string, Manifest> | null = null;
function lastKnown(url: string): Manifest | null {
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

const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
/** A card as an app sent it, cut to what a card can be (an app can't make the chat's file grow without bound). */
function cleanCard(c: any): Card | undefined {
  if (!c || typeof c !== "object" || !text(c.title, 300)) return undefined;
  const json = JSON.stringify(c);
  return json.length > 400_000
    ? { title: text(c.title, 300), text: "(This card was too large to show.)" }
    : JSON.parse(json);
}
const cleanResult = (r: any): ToolResult => ({
  text: text(r?.text, 60_000) || "(The tool said nothing.)",
  ...(cleanCard(r?.card) ? { card: cleanCard(r.card) } : {}),
  ...(r?.open !== undefined ? { open: r.open } : {}),
});

/** Runs one of an added app's tools: its progress lines go to the chat as they come, its result comes back. */
async function call(
  url: string,
  appName: string,
  tool: string,
  args: Record<string, unknown>,
  ctx: RunContext,
): Promise<ToolResult> {
  const { signal, status, ...context } = ctx;
  let res: Response;
  try {
    res = await fetch(`${url}/api/portal/tools/${tool}`, {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json", ...headersFor(url) },
      body: JSON.stringify({ args, context }),
    });
  } catch {
    throw new Error(signal.aborted ? "Cancelled" : `${appName} isn't answering. Start it, then try again.`);
  }
  if (!res.ok)
    throw new Error(
      text(((await res.json().catch(() => null)) as any)?.error, 500) || `${appName} said ${res.status}.`,
    );
  if (!String(res.headers.get("content-type") || "").includes("ndjson"))
    return cleanResult(await res.json().catch(() => null));
  for await (const line of lines(res)) {
    let ev: ToolLine;
    try {
      ev = JSON.parse(line);
    } catch {
      continue;
    }
    if (ev.type === "status") status(text(ev.text, 200));
    else if (ev.type === "error") throw new Error(text(ev.error, 500) || "It didn't work.");
    else if (ev.type === "result") return cleanResult(ev);
  }
  throw new Error(`${appName} stopped before finishing.`);
}

async function added(entry: AppEntry): Promise<LiveApp> {
  const { manifest: m, problem } = entry.enabled
    ? await manifestOf(entry.url)
    : { manifest: null, problem: "switched off" };
  // (Not running: shown as it last was, without its tools.)
  const was = m ? null : lastKnown(entry.url),
    d = m || was;
  const tools: LiveTool[] = (m?.tools || []).map((t) => ({
    name: `${m!.id}_${t.name}`,
    label: t.label || t.name.replace(/_/g, " "),
    description: t.description,
    parameters: t.parameters || { type: "object", properties: {} },
    hidden: !!t.hidden,
    ...(t.saying ? { saying: () => t.saying! } : {}),
    run: (args, ctx) => call(entry.url, m!.name, t.name, args, ctx),
  }));
  return {
    id: d?.id || entry.url,
    name: d?.name || new URL(entry.url).host,
    description: d?.description || "",
    icon: d?.icon || "box",
    guide: m?.guide || "",
    builtIn: false,
    url: entry.url,
    page: d?.page || "",
    version: m?.version || "",
    enabled: entry.enabled,
    running: !!m,
    problem,
    wants: d?.wants || [],
    restart: !!m?.restart,
    examples: m?.examples || [],
    grants: entry.grants,
    launch: d?.launch,
    tools,
  };
}

/** Asks an app to restart itself (one whose manifest says it can), then waits until it answers again. The app may
 *  build itself first, so its answer can take a while; `rebuilt` passes on whether it said it did. */
export async function restartApp(url: string, name: string): Promise<{ ok: true; rebuilt: boolean; version: string }> {
  let res: Response;
  try {
    res = await fetch(`${url}/api/portal/restart`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headersFor(url) },
      body: "{}",
      signal: AbortSignal.timeout(5 * 60_000),
    });
  } catch {
    throw new Error(`${name} isn't answering, so it can't be asked to restart. Start it the way you usually do.`);
  }
  const said: any = await res.json().catch(() => null);
  if (!res.ok) throw new Error(text(said?.error, 600) || `${name} said ${res.status}.`);
  // It ends a moment after answering, and the new copy needs a moment to come up: first let it go, then wait for it.
  // No fixed wait: it's asked until it stops answering (three seconds at most), then until it answers again.
  const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
  for (const t0 = Date.now(); Date.now() - t0 < 3000 && (await manifestOf(url, true)).manifest;) await pause(100);
  for (const t0 = Date.now(); Date.now() - t0 < 60_000;) {
    const { manifest } = await manifestOf(url, true);
    if (manifest) return { ok: true, rebuilt: said?.rebuilt === true, version: manifest.version || "" };
    await pause(Date.now() - t0 < 5000 ? 100 : 500);
  }
  throw new Error(`${name} ended but didn't come back within a minute. Start it the way you usually do.`);
}

/** Every app, as it stands right now. */
export async function liveApps(): Promise<LiveApp[]> {
  const list = await Promise.all(readSettings().apps.map(added));
  // (Two added apps with the same id: the first keeps it, so tool names stay unique.)
  const ids = new Set<string>();
  return [
    ...list.filter((a) => (ids.has(a.id) ? false : (ids.add(a.id), true))),
    mailApp(),
    driveApp(),
    webApp(),
    skillsApp(),
  ];
}
