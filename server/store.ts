// Settings and chats, kept as files in data/ next to the project (git-ignored). API keys stay in settings.json and
// never go to the page.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { baseFor, looseAddress, type ServerKind } from "../shared/network";
import { cleanTheme, DEFAULT_THEME } from "../shared/theme";
import {
  CLOUD_IDS,
  STRATA_EFFORTS,
  type AppEntry,
  type Chat,
  type ChatSummary,
  type CloudId,
  type KeyView,
  type Server,
  type Settings,
  type SettingsView,
} from "../shared/types";

export const DATA = path.resolve(process.env.PORTAL_DATA || path.join(process.cwd(), "data"));
const SETTINGS_FILE = path.join(DATA, "settings.json");
const CHATS = path.join(DATA, "chats");

/** The contexts a Strata model can be started with (Settings → Local models → Strata). These are the
 *  ones offered as buttons; any size between the two limits below can be typed. Qwen4-35B-A3B is made for 1,048,576
 *  by its model card; Strata 0.2.29 takes 256k as what it was trained on and adds rope scaling past that (which of
 *  the two is right isn't settled), and people report it getting vaguer past 256k. */
export const STRATA_CTX = [32768, 65536, 131072, 262144, 524288, 1048576];
const STRATA_CTX_MIN = 4096,
  STRATA_CTX_MAX = 8388608;
const DEFAULTS: Settings = {
  ai: {
    ollamaUrl: "http://127.0.0.1:11434",
    strataUrl: "http://127.0.0.1:8080",
    strataModel: "",
    strataCtx: 131072,
    strataEffort: "high",
    codeEffort: "high",
    strataIdle: 0,
    strataRate: 0,
    autoStart: { ollama: true, strata: false },
    findLocal: true,
    servers: [],
    keys: {},
    defaultModel: "",
    numCtx: 16384,
    localHelpers: 1,
    instructions: "",
    geminiProject: "",
  },
  // The trip planner at its usual address, with what it had before apps were a list. Others are added in Settings.
  apps: [
    { url: "http://127.0.0.1:5173", enabled: true, grants: { models: true, gmail: true, drive: true, cloud: true } },
  ],
  games: { on: false, stop: false, extra: [], not: [] },
  mail: { cloud: false, signatures: {} },
  theme: DEFAULT_THEME,
  // (A new chat, as it always opened.)
  start: { show: "new", project: "", app: "" },
};

const str = (v: unknown, max = 300) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const url = (v: unknown, fallback: string) => {
  const s = str(v).replace(/\/+$/, "");
  return /^https?:\/\/[^\s]+$/.test(s) ? s : fallback;
};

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

function clean(s: any): Settings {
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

let cache: Settings | null = null;
export function readSettings(): Settings {
  if (!cache) {
    try {
      cache = clean(JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8")));
    } catch {
      cache = clean({});
    }
  }
  return cache;
}

/** Saves a change from the page. Keys: a server sent without one keeps the key it had; a cloud key is only changed
 *  when it's sent ("" removes it). */
export function writeSettings(patch: any): Settings {
  const now = readSettings();
  const ai: any = { ...now.ai, ...(patch?.ai || {}) };
  if (Array.isArray(patch?.ai?.servers)) {
    ai.servers = patch.ai.servers.map((p: any) => ({
      ...p,
      apiKey: typeof p?.apiKey === "string" ? p.apiKey : now.ai.servers.find((x) => x.id === p?.id)?.apiKey,
    }));
  }
  ai.keys = { ...now.ai.keys };
  for (const id of CLOUD_IDS) if (typeof patch?.ai?.keys?.[id] === "string") ai.keys[id] = patch.ai.keys[id];
  cache = clean({
    ai,
    apps: Array.isArray(patch?.apps) ? patch.apps : now.apps,
    games: { ...now.games, ...(patch?.games || {}) },
    mail: {
      ...now.mail,
      ...(patch?.mail || {}),
      signatures: { ...now.mail.signatures, ...(patch?.mail?.signatures || {}) },
    },
    theme: patch?.theme || now.theme,
    start: { ...now.start, ...(patch?.start || {}) },
  });
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(cache, null, 2), { mode: 0o600 });
  return cache;
}

const hint = (key?: string) => (key ? `…${key.slice(-4)}` : "");
export function settingsView(s = readSettings()): SettingsView {
  return {
    ...s,
    ai: {
      ...s.ai,
      servers: s.ai.servers.map(({ apiKey, ...p }) => ({ ...p, keyHint: hint(apiKey) })),
      keys: Object.fromEntries(
        CLOUD_IDS.map((id) => [id, { set: !!s.ai.keys[id], hint: hint(s.ai.keys[id]) }]),
      ) as Record<CloudId, KeyView>,
    },
  };
}

const chatFile = (id: string) => (/^[\w-]{6,40}$/.test(id) ? path.join(CHATS, `${id}.json`) : null);

export function readChat(id: string): Chat | null {
  const f = chatFile(id);
  try {
    return f ? JSON.parse(fs.readFileSync(f, "utf8")) : null;
  } catch {
    return null;
  }
}
export function writeChat(chat: Chat) {
  const f = chatFile(chat.id);
  if (!f) return;
  fs.mkdirSync(CHATS, { recursive: true });
  fs.writeFileSync(f, JSON.stringify(chat));
}
export function newChat(): Chat {
  const now = Date.now();
  return { id: crypto.randomUUID(), title: "New chat", createdAt: now, updatedAt: now, messages: [], history: [] };
}
export function deleteChat(id: string) {
  const f = chatFile(id);
  if (f) fs.rmSync(f, { force: true });
}

export function allChats(): Chat[] {
  if (!fs.existsSync(CHATS)) return [];
  return fs
    .readdirSync(CHATS)
    .filter((f) => f.endsWith(".json"))
    .flatMap((f) => {
      const c = readChat(f.slice(0, -5));
      return c ? [c] : [];
    })
    .sort((a, b) => b.updatedAt - a.updatedAt);
}
const textOf = (c: Chat) =>
  c.messages.map((m) => m.text || (m.parts || []).map((p) => (p.type === "text" ? p.text : "")).join(" "));

/** The chats, newest first; with `q`, only those that mention it (in the title or a message), with the line it's in. */
export function listChats(q = ""): ChatSummary[] {
  const needle = q.trim().toLowerCase();
  return allChats().flatMap((c): ChatSummary[] => {
    const sum = { id: c.id, title: c.title, updatedAt: c.updatedAt };
    if (!needle) return [sum];
    const hit = textOf(c).find((t) => t.toLowerCase().includes(needle));
    if (!hit && !c.title.toLowerCase().includes(needle)) return [];
    if (!hit) return [sum];
    const at = hit.toLowerCase().indexOf(needle),
      from = Math.max(0, at - 50);
    return [
      {
        ...sum,
        snippet: `${from ? "…" : ""}${hit.slice(from, at + needle.length + 90).replace(/\s+/g, " ")}${hit.length > at + needle.length + 90 ? "…" : ""}`,
      },
    ];
  });
}
