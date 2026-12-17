// Which setting a model means, the guard for what's never a chat's, and a line of settings_read.
import {
  NEVER,
  neverAnswer,
  SETTINGS,
  tableProblems,
  type NeverDef,
  type SettingDef,
} from "../../../shared/own-settings";
import type { OwnContext } from "../tools";
import { Refused } from "../where";
import { text } from "./browser";
import { readOne } from "./read-one";
import { allowed, say } from "./value";

// ---- Which setting a model means, and the guard -------------------------------------------------------------------

/** One of NEVER that `said` names (by its id, its title, or words a request for it has). */
export function neverOf(said: string): NeverDef | undefined {
  const low = said.toLowerCase().trim();
  if (!low) return undefined;
  return (
    NEVER.find((n) => n.id === low || n.title.toLowerCase() === low) ||
    NEVER.find((n) =>
      n.words.some((w) => new RegExp(`(^|[^a-z])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z])`).test(low)),
    )
  );
}
/** The setting `said` means: its id, its title, or words of its title. Throws Refused (with where in Settings) for
 *  what NEVER holds, before anything else is looked at. */
export function settingOf(said: unknown): SettingDef {
  const q = text(said, 200),
    low = q.toLowerCase();
  if (!q) throw new Refused("Say which setting: its id (settings_read lists them).");
  const exact = SETTINGS.find((s) => s.id.toLowerCase() === low);
  if (exact) return exact;
  const titled = SETTINGS.filter((s) => s.title.toLowerCase() === low);
  if (titled.length === 1) return titled[0];
  const never = neverOf(q);
  if (never) throw new Refused(neverAnswer(never));
  const words = low.split(/\s+/).filter(Boolean),
    hits = SETTINGS.filter((s) => words.every((w) => `${s.id} ${s.title} ${s.place}`.toLowerCase().includes(w)));
  if (hits.length === 1) return hits[0];
  throw new Refused(
    hits.length
      ? `Several settings fit "${q.slice(0, 80)}": ${hits
          .slice(0, 8)
          .map((s) => `${s.id} ("${s.title}")`)
          .join(", ")}. Give its id.`
      : `There is no setting "${q.slice(0, 80)}" a chat can change. settings_read lists them.`,
  );
}

/** One line of settings_read for a setting and its value now. */
export async function line(s: SettingDef, ctx: OwnContext, full: boolean): Promise<string> {
  const head = `- ${s.id}: "${s.title}" (Settings → ${s.place})`;
  try {
    if (s.id === "updates") {
      if (!full) return `${head}: ask for it by name (settings_read with find "updates") to look for a newer version.`;
      const u: any = await readOne(s, ctx);
      return `${head}: version ${u.version} runs${u.info ? `; ${u.info.newer ? `${u.info.latest} is out (the user installs it in Settings → Updates)` : "it's the newest"}` : ""}${u.error ? `; looking failed: ${u.error}` : ""}${u.packaged ? "" : " (a copy run from its folder: it doesn't update itself)"}.`;
    }
    if (s.id === "lsp") {
      const b: any = await readOne(s, ctx);
      return `${head}:\n${(b.servers || []).map((x: any) => `  - ${x.id}: ${x.name} (.${(x.exts || []).join(", .")}): ${x.installing ? "being installed" : x.ready ? "ready" : x.source === "download" ? "not installed (a download)" : `not found${x.error ? `: ${x.error}` : " (a program of the user's own, on the PATH)"}`}`).join("\n")}`;
    }
    const v = await readOne(s, ctx);
    const value =
      v === undefined ? (s.where === "browser" ? "not known (the page didn't say)" : "not known") : say(s, v);
    return `${head}: ${value}${s.readOnly ? "" : ` [${allowed(s)}]`}${full ? `. ${s.about}` : ""}`;
  } catch (e) {
    return `${head}: couldn't be read (${(e as Error).message})`;
  }
}

export const problems = tableProblems();
if (problems.length) console.error(`The settings a chat may change aren't offered: ${problems.join("; ")}`);
