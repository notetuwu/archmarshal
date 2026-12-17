// Settings as read from settings.json, made safe: every value checked, anything unknown or out of range replaced by
// its default, and what older versions kept carried over.
import crypto from "node:crypto";
import { baseFor, looseAddress, type ServerKind } from "../../shared/network";
import { cleanTheme } from "../../shared/theme";
import { CLOUD_IDS, STRATA_EFFORTS, type AppEntry, type Server, type Settings } from "../../shared/types";
import { DEFAULTS, STRATA_CTX_MAX, STRATA_CTX_MIN, str, url } from "./defaults";

function cleanServer(p: any): Server | null {
  // (One added in Settings → Local models → Other computers says what it speaks, and its address may be typed loosely:
  // "raspberrypi.local", "192.168.1.50:11434". One added before that keeps its address as it was.)
  const kind = p?.kind === "ollama" || p?.kind === "openai" ? (p.kind as ServerKind) : undefined;
  const loose = kind ? looseAddress(str(p?.baseUrl)) : null;
  const baseUrl = kind ? (loose ? baseFor(kind, loose) : "") : url(p?.baseUrl, "");
  if (!baseUrl) return null;
  return {
    id: /^[\w-]{1,40}$/.test(String(p?.id || "")) ? String(p.id) : `s${crypto.randomUUID().slice(0, 8)}`,
    name: str(p?.name, 40) || new URL(baseUrl).host,
    baseUrl,
    ...(str(p?.apiKey, 400) ? { apiKey: str(p.apiKey, 400) } : {}),
    ...(kind ? { kind } : {}),
    ...(typeof p?.own === "boolean" ? { own: p.own } : {}),
  };
}

/** The added apps, one per address. (Before apps were a list there was only the trip planner: it carries over.) */
function cleanApps(a: any): AppEntry[] {
  if (a?.trip && !Array.isArray(a))
    return [
      {
        url: url(a.trip.url, DEFAULTS.apps[0].url),
        enabled: a.trip.enabled !== false,
        grants: { models: true, gmail: true, drive: true, cloud: true },
      },
    ];
  if (!Array.isArray(a)) return DEFAULTS.apps;
  const seen = new Set<string>();
  return a
    .map((x: any): AppEntry | null => {
      const at = url(x?.url, "");
      // (How to start it: only kept with a command, for an app on this computer.)
      const start =
        str(x?.start?.command, 1000) && /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(at)
          ? { cwd: str(x.start.cwd, 500), command: str(x.start.command, 1000), auto: x.start.auto === true }
          : null;
      return at && !seen.has(at) && seen.add(at)
        ? {
            url: at,
            enabled: x.enabled !== false,
            grants: {
              models: x.grants?.models === true,
              gmail: x.grants?.gmail === true,
              drive: x.grants?.drive === true,
              cloud: x.grants?.cloud === true,
            },
            ...(start ? { start } : {}),
          }
        : null;
    })
    .filter((x: AppEntry | null): x is AppEntry => !!x)
    .slice(0, 30);
}

/** Programs by full path or name ("blender.exe"; "steam:123" for one of Steam's), each once. */
function cleanPrograms(v: unknown): string[] {
  const seen = new Set<string>();
  return (Array.isArray(v) ? v : [])
    .map((x) => str(x, 500).replace(/^"|"$/g, ""))
    .filter((x) => x && !/[|\u0000-\u001f]/.test(x) && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()))
    .slice(0, 100);
}

export function clean(s: any): Settings {
  const ai = s?.ai || {},
    ctx = Number(ai.numCtx);
  // (The first version kept a list of "providers": its Ollama address and other servers carry over.)
  const old: any[] = Array.isArray(ai.providers) ? ai.providers : [];
  const keys: Settings["ai"]["keys"] = {};
  for (const id of CLOUD_IDS) if (str(ai.keys?.[id], 400)) keys[id] = str(ai.keys[id], 400);
  return {
    ai: {
      ollamaUrl: url(ai.ollamaUrl ?? old.find((p) => p?.kind === "ollama")?.baseUrl, DEFAULTS.ai.ollamaUrl),
      strataUrl: url(ai.strataUrl, DEFAULTS.ai.strataUrl),
      strataModel: /^[\w.\-]{0,60}\/[\w.\-]{1,60}$/.test(str(ai.strataModel)) ? str(ai.strataModel) : "",
      strataCtx:
        Number(ai.strataCtx) >= STRATA_CTX_MIN && Number(ai.strataCtx) <= STRATA_CTX_MAX
          ? Math.round(Number(ai.strataCtx))
          : DEFAULTS.ai.strataCtx,
      strataEffort: STRATA_EFFORTS.includes(ai.strataEffort) ? ai.strataEffort : DEFAULTS.ai.strataEffort,
      // (Code chats were always asked with "high", whatever the setting said: Claude Code says so in every request.)
      codeEffort:
        ai.codeEffort === "off"
          ? "low"
          : STRATA_EFFORTS.includes(ai.codeEffort)
            ? ai.codeEffort
            : DEFAULTS.ai.codeEffort,
      // (Whole minutes, a day at most. Settings offers a few; any number is kept, which is how it's tried out with 1.)
      strataIdle: Math.max(0, Math.min(1440, Math.round(Number(ai.strataIdle)) || 0)),
      // (MB a second to a tenth, 0.1 to 10,000; 0 or anything else: no limit.)
      strataRate: Math.max(0, Math.min(10000, Math.round(Number(ai.strataRate) * 10) / 10 || 0)),
      // (Ollama was always started when it wasn't running, so that stays on until it's switched off.)
      autoStart: { ollama: ai.autoStart?.ollama !== false, strata: ai.autoStart?.strata === true },
      findLocal: ai.findLocal !== false,
      servers: (Array.isArray(ai.servers) ? ai.servers : old.filter((p) => p?.kind === "openai"))
        .map(cleanServer)
        .filter((p: Server | null): p is Server => !!p),
      keys,
      defaultModel: str(ai.defaultModel),
      numCtx: Number.isFinite(ctx) && ctx >= 2048 && ctx <= 262144 ? Math.round(ctx) : DEFAULTS.ai.numCtx,
      localHelpers:
        Number(ai.localHelpers) >= 1 && Number(ai.localHelpers) <= 8
          ? Math.round(Number(ai.localHelpers))
          : DEFAULTS.ai.localHelpers,
      instructions: str(ai.instructions, 4000),
      geminiProject: /^[\w:.-]{4,60}$/.test(str(ai.geminiProject, 60)) ? str(ai.geminiProject, 60) : "",
    },
    apps: cleanApps(s?.apps),
    games: {
      on: s?.games?.on === true,
      stop: s?.games?.stop === true,
      extra: cleanPrograms(s?.games?.extra),
      not: cleanPrograms(s?.games?.not),
    },
    mail: {
      cloud: s?.mail?.cloud === true,
      // What goes under every new email, by the account it's sent from.
      signatures: Object.fromEntries(
        Object.entries(s?.mail?.signatures && typeof s.mail.signatures === "object" ? s.mail.signatures : {})
          .filter(([k, v]) => /^[^\s@]+@[^\s@]+$/.test(k) && typeof v === "string" && v.trim())
          .slice(0, 20)
          .map(([k, v]) => [k, String(v).slice(0, 2000)]),
      ),
    },
    theme: cleanTheme(s?.theme),
    start: {
      show: ["new", "last", "project", "app"].includes(s?.start?.show) ? s.start.show : DEFAULTS.start.show,
      project: /^[\w-]{6,40}$/.test(str(s?.start?.project)) ? str(s.start.project) : "",
      app: str(s?.start?.app),
    },
  };
}
