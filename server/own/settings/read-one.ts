// A setting's value now, read where it's kept: settings.json, one of Archmarshal's own routes, or the browser.
import type { SettingDef } from "../../../shared/own-settings";
import { projectList } from "../../projects";
import { readSettings } from "../../store";
import { reach } from "../reach";
import type { OwnContext } from "../tools";
import { Refused } from "../where";
import { browserOf } from "./browser";

// ---- Reading and writing each, by where it's kept -----------------------------------------------------------------

export const at = (o: any, path: string) => path.split(".").reduce((x, k) => (x == null ? x : x[k]), o);
export const ok = (r: { status: number; body: any }, what: string) => {
  if (r.status >= 300) throw new Refused(`${what}: ${r.body?.error || `status ${r.status}`}.`);
  return r.body;
};

/** A setting's value now (undefined: not known). */
export async function readOne(s: SettingDef, ctx: OwnContext, item = ""): Promise<unknown> {
  if (s.where === "browser") return browserOf(ctx.chatId)?.[s.id];
  if (s.where === "server") {
    const all = readSettings();
    if (s.id === "theme.preset") return all.theme.preset;
    if (s.id === "start")
      return all.start.show === "project"
        ? `project ${projectList().find((p) => p.id === all.start.project)?.name || all.start.project}`
        : all.start.show === "app"
          ? `app ${all.start.app}`
          : all.start.show;
    return at(all, s.path!);
  }
  switch (s.id) {
    case "voice.input": {
      const b = ok(await reach.route("GET", "/api/voice"), "Voice input couldn't be read");
      return b.engine || null;
    }
    case "voice.whisper":
    case "voice.parakeet":
    case "voice.ultra":
      return !!ok(await reach.route("GET", "/api/voice"), "Voice input couldn't be read")[s.id.slice(6)]?.installed;
    case "speech.voices":
      return !!ok(await reach.route("GET", "/api/voice/speech"), "Reading aloud couldn't be read").installed;
    case "speech.kokoro":
      return !!ok(await reach.route("GET", "/api/voice/speech"), "Reading aloud couldn't be read").kokoro?.installed;
    case "speech.voice":
    case "speech.voiceDe":
    case "speech.rate":
    case "speech.auto":
      return ok(await reach.route("GET", "/api/voice/speech"), "Reading aloud couldn't be read")[s.id.slice(7)];
    case "editor.suggest":
    case "editor.suggestModel":
    case "editor.suggestDelay":
    case "editor.suggestSize":
    case "editor.suggestWake": {
      const b = ok(await reach.route("GET", "/api/code/x/complete"), "The editor's suggestions couldn't be read");
      return b.settings?.[SUGGEST[s.id]];
    }
    case "lsp": {
      const b = ok(await reach.route("GET", "/api/code/lsp"), "The language servers couldn't be read");
      const one = (b.servers || []).find((x: any) => x.id === item);
      return item ? (one ? !!one.ready : undefined) : b;
    }
    case "updates":
      return ok(await reach.route("GET", "/api/update"), "Updates couldn't be looked at");
    case "updates.auto":
      return ok(await reach.route("GET", "/api/update"), "Updates couldn't be looked at").auto;
  }
  return undefined;
}

export const SUGGEST: Record<string, string> = {
  "editor.suggest": "on",
  "editor.suggestModel": "model",
  "editor.suggestDelay": "delay",
  "editor.suggestSize": "size",
  "editor.suggestWake": "wake",
};
