// A setting written where it's kept; the page of the chat is told.
import { PRESETS, type Theme } from "../../../shared/theme";
import type { SettingDef } from "../../../shared/own-settings";
import { readSettings, writeSettings } from "../../store";
import { reach } from "../reach";
import type { OwnContext } from "../tools";
import { Refused } from "../where";
import { browser, browserOf } from "./browser";
import { ok, SUGGEST } from "./read-one";

/** Black or white, whichever reads better on `hex`. */
function inkOn(hex: string) {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? "#111111" : "#ffffff";
}

/** Writes it where it's kept; the page of the chat is told (it reads its settings again, or sets the browser's). */
export async function writeOne(s: SettingDef, v: unknown, ctx: OwnContext, item = ""): Promise<void> {
  if (s.where === "browser") {
    if (!reach.tellPage(ctx.chatId, { type: "setting", id: s.id, value: v }))
      throw new Refused(
        `No page of this chat is open to set it in (it's kept in the browser). The user can change it in Settings → ${s.place}.`,
      );
    browser.set(ctx.chatId, { ...(browserOf(ctx.chatId) || {}), [s.id]: v });
    return;
  }
  if (s.where === "server") {
    const now = readSettings();
    if (s.id === "start") writeSettings({ start: v });
    else if (s.path!.startsWith("theme")) {
      const t: Theme = structuredClone(now.theme);
      if (s.id === "theme.preset") {
        const p = PRESETS[String(v)];
        Object.assign(t, structuredClone(p.theme), { preset: String(v) });
      } else if (s.id === "theme.accent") {
        t.colors.accent = String(v);
        t.colors.accentInk = inkOn(String(v));
        t.preset = "";
      } else {
        const keys = s.path!.split(".").slice(1),
          last = keys.pop()!;
        (keys.reduce((o: any, k) => o[k], t) as any)[last] = v;
        // (As the Theme page does: a look changed by hand is no preset any more; the name and the picture aren't the look.)
        if (!/^theme\.(brand|tagline|wallpaper)/.test(s.path!)) t.preset = "";
      }
      writeSettings({ theme: t });
    } else if (s.path === "ai.autoStart.ollama" || s.path === "ai.autoStart.strata")
      writeSettings({ ai: { autoStart: { ...now.ai.autoStart, [s.path.split(".")[2]]: v } } });
    else writeSettings({ ai: { [s.path!.split(".")[1]]: v } });
  } else {
    switch (s.id) {
      case "voice.input":
        ok(await reach.route("PUT", "/api/voice/engine", { engine: v }), "Voice input's model wasn't changed");
        break;
      case "voice.whisper":
      case "voice.parakeet":
      case "voice.ultra":
        ok(
          await reach.route(v ? "POST" : "DELETE", `/api/voice/${s.id.slice(6)}`),
          v ? "The download didn't start" : "It wasn't removed",
        );
        break;
      case "speech.voices":
      case "speech.kokoro":
        ok(
          await reach.route(v ? "POST" : "DELETE", `/api/voice/${s.id === "speech.kokoro" ? "kokoro" : "supertonic"}`),
          v ? "The download didn't start" : "It wasn't removed",
        );
        break;
      case "speech.voice":
      case "speech.voiceDe":
      case "speech.rate":
      case "speech.auto":
        ok(await reach.route("PUT", "/api/voice/speech", { [s.id.slice(7)]: v }), "Reading aloud wasn't changed");
        break;
      case "editor.suggest":
      case "editor.suggestModel":
      case "editor.suggestDelay":
      case "editor.suggestSize":
      case "editor.suggestWake":
        ok(
          await reach.route("PUT", "/api/code/x/complete", { [SUGGEST[s.id]]: v }),
          "The editor's suggestions weren't changed",
        );
        break;
      case "lsp":
        ok(
          await reach.route(
            v ? "POST" : "DELETE",
            v ? `/api/code/lsp/${item}/install` : `/api/code/lsp/${item}`,
            v ? {} : undefined,
          ),
          v ? "It wasn't installed" : "It wasn't removed",
        );
        break;
      case "updates.auto":
        ok(await reach.route("PUT", "/api/update/auto", { auto: v }), "It wasn't changed");
        break;
      default:
        throw new Refused(`${s.title} can't be changed from a chat.`);
    }
  }
  reach.tellPage(ctx.chatId, { type: "setting", id: s.id, value: v, server: true });
}
