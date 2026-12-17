// The app tools' shared helpers: reading what a model said, an app's address, and which app a model means.
import type { AppEntry } from "../../../shared/types";
import type { LiveApp } from "../../apps/app";
import { liveApps } from "../../apps/registry";
import { readSettings } from "../../store";
import { Refused } from "../where";

export const str = (description: string) => ({ type: "string", description });
export const text = (v: unknown, max = 200) =>
  typeof v === "string"
    ? v
        .replace(/[\u0000-\u001f]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max)
    : "";
export const LOCAL = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/;
export const portOf = (url: string) => {
  try {
    const u = new URL(url);
    return Number(u.port) || (u.protocol === "https:" ? 443 : 80);
  } catch {
    return 0;
  }
};
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
export const WANTS: Record<string, string> = {
  models: "the AI models and keys",
  gmail: "Gmail",
  drive: "Google Drive",
  cloud: "Google Cloud projects",
};
export const NO_GRANTS = { models: false, gmail: false, drive: false, cloud: false };

// ---- Which app they mean -------------------------------------------------------------------------------------------

export async function pick(said: unknown): Promise<{ app: LiveApp; entry?: AppEntry }> {
  const q = text(said, 300),
    all = await liveApps();
  if (!q) throw new Refused("Say which app: its name, id or address (apps_list).");
  const low = q.toLowerCase().replace(/\/+$/, "");
  const app =
    all.find((a) => a.id.toLowerCase() === low) ||
    all.find((a) => a.url && a.url.toLowerCase() === low) ||
    all.find((a) => a.name.toLowerCase() === low) ||
    all.filter((a) => a.name.toLowerCase().includes(low)).find((_, i, l) => l.length === 1);
  if (!app) throw new Refused(`There is no app "${q.slice(0, 80)}". apps_list shows the ones there are.`);
  return { app, entry: app.builtIn ? undefined : readSettings().apps.find((e) => e.url === app.url) };
}
export const builtIn = (a: LiveApp) =>
  new Refused(`${a.name} is part of Archmarshal: it's always there, and isn't started, stopped, added or removed.`);
export const how = (s: AppEntry["start"]) => (s ? `${s.command}${s.cwd ? ` in ${s.cwd}` : ""}` : "");
