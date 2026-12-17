// Settings, kept in settings.json and read once (then from memory). API keys stay there and never go to the page:
// the page gets settingsView, with only the end of each key.
import fs from "node:fs";
import { CLOUD_IDS, type CloudId, type KeyView, type Settings, type SettingsView } from "../../shared/types";
import { clean } from "./clean";
import { DATA, SETTINGS_FILE } from "./paths";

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
