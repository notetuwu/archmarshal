// Archmarshal's own tools: its settings, from the one table in shared/own-settings.ts. Reading them (settings_read),
// changing one (setting_change, asked with its title and the old and new value in plain words), downloading or
// removing a part (download_part: a language server, a voice-input model, the reading voices; "changes the computer"),
// and the model a new chat starts with (model_default). What the table's NEVER holds is refused before anything else,
// with where in Settings the person does it.
//
// Where each is kept: settings.json (server/store.ts), one of Archmarshal's own routes (reached over the loopback,
// reach.ts), or the browser. The browser's: the page sends what it has with each turn (TurnRequest.browser, kept here
// by chat with noteBrowser), and a change is a "setting" event of the chat's running turn, which the page that follows
// it carries out (src/ownSettings.ts). No new connection: the turn's own stream is the one the page already reads.
import { PRESETS, type Theme } from "../../shared/theme";
import { MANNERS } from "../../shared/manner";
import {
  BROWSER_IDS,
  NEVER,
  neverAnswer,
  SETTINGS,
  sayValue,
  tableProblems,
  type NeverDef,
  type SettingDef,
} from "../../shared/own-settings";
import { projectList } from "../projects";
import { readSettings, writeSettings } from "../store";
import { chatModel, pickModel } from "./models";
import { reach } from "./reach";
import type { OwnContext, OwnResult, OwnTool, Proposal } from "./tools";
import { Refused } from "./where";

const str = (description: string) => ({ type: "string", description });
const text = (v: unknown, max = 200) =>
  typeof v === "string"
    ? v
        .replace(/[\u0000-\u0008\u000b-\u001f]+/g, " ")
        .trim()
        .slice(0, max)
    : typeof v === "number" || typeof v === "boolean"
      ? String(v)
      : "";

// ---- What the browser keeps, as its page last said ---------------------------------------------------------------

const browser = new Map<string, Record<string, unknown>>();
let lastBrowser: Record<string, unknown> | null = null;
/** What a page sent with a turn (only the table's browser settings, plain values). */
export function noteBrowser(chatId: string, values: unknown) {
  if (!values || typeof values !== "object" || Array.isArray(values)) return;
  const clean: Record<string, unknown> = {};
  for (const id of BROWSER_IDS) {
    const v = (values as Record<string, unknown>)[id];
    if (
      typeof v === "boolean" ||
      (typeof v === "number" && Number.isFinite(v)) ||
      (typeof v === "string" && v.length <= 600)
    )
      clean[id] = v;
  }
  if (!Object.keys(clean).length) return;
  browser.set(chatId, clean);
  lastBrowser = clean;
  if (browser.size > 200) browser.delete(browser.keys().next().value!);
}
const browserOf = (chatId: string) => browser.get(chatId) || lastBrowser;

// ---- Reading and writing each, by where it's kept -----------------------------------------------------------------

const at = (o: any, path: string) => path.split(".").reduce((x, k) => (x == null ? x : x[k]), o);
const ok = (r: { status: number; body: any }, what: string) => {
  if (r.status >= 300) throw new Refused(`${what}: ${r.body?.error || `status ${r.status}`}.`);
  return r.body;
};

/** A setting's value now (undefined: not known). */
async function readOne(s: SettingDef, ctx: OwnContext, item = ""): Promise<unknown> {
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
const SUGGEST: Record<string, string> = {
  "editor.suggest": "on",
  "editor.suggestModel": "model",
  "editor.suggestDelay": "delay",
  "editor.suggestSize": "size",
  "editor.suggestWake": "wake",
};

/** Black or white, whichever reads better on `hex`. */
function inkOn(hex: string) {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? "#111111" : "#ffffff";
}

/** Writes it where it's kept; the page of the chat is told (it reads its settings again, or sets the browser's). */
async function writeOne(s: SettingDef, v: unknown, ctx: OwnContext, item = ""): Promise<void> {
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

// ---- What a model says, made a value ------------------------------------------------------------------------------

const BOOL: Record<string, boolean> = {
  on: true,
  off: false,
  yes: true,
  no: false,
  true: true,
  false: false,
  "1": true,
  "0": false,
  enabled: true,
  disabled: false,
  enable: true,
  disable: false,
};
const INSTALLED: Record<string, boolean> = {
  installed: true,
  install: true,
  download: true,
  yes: true,
  true: true,
  removed: false,
  remove: false,
  uninstall: false,
  delete: false,
  no: false,
  false: false,
};

async function valueOf(s: SettingDef, raw: unknown, ctx: OwnContext): Promise<unknown> {
  const said = text(raw, s.most ? s.most + 50 : 300),
    low = said.toLowerCase();
  const bad = (why: string): never => {
    throw new Refused(`"${said.slice(0, 80)}" isn't a value for "${s.title}": ${why}`);
  };
  switch (s.kind) {
    case "bool": {
      const v = typeof raw === "boolean" ? raw : BOOL[low];
      return v === undefined ? bad("say on or off.") : v;
    }
    case "installed": {
      const v = typeof raw === "boolean" ? raw : INSTALLED[low];
      return v === undefined ? bad("say install or remove.") : v;
    }
    case "model": {
      if (!low || low === "none" || low === "default" || low === "the chat's own") return "";
      return (await pickModel(said, chatModel(ctx.chatId))).id;
    }
    case "choice": {
      const hit =
        s.choices!.find(([v, label]) => String(v).toLowerCase() === low || label.toLowerCase() === low) ||
        s
          .choices!.filter(([v, label]) => `${v} ${label}`.toLowerCase().includes(low) && low)
          .find((_, i, l) => l.length === 1);
      return hit ? hit[0] : bad(`it's one of ${allowed(s)}.`);
    }
    case "number": {
      const choice = s.choices?.find(([, label]) => label.toLowerCase() === low);
      if (choice) return choice[0];
      const m = low
        .replace(/[\s,_]/g, "")
        .replace(new RegExp(`${s.unit || "~"}$`), "")
        .replace(/(tokens?|seconds?|s|ms|px|%)$/, "")
        .match(/^(\d+(?:\.\d+)?)(k|m)?$/);
      if (!m) return bad(`say a number${s.unit ? ` of ${s.unit}` : ""}.`);
      const v = Number(m[1]) * (m[2] === "m" ? 1048576 : m[2] === "k" ? 1024 : 1);
      if (v < s.min! || v > s.max!) return bad(`it's ${s.min} to ${s.max}${s.unit ? ` ${s.unit}` : ""}.`);
      return s.unit === "tokens" || s.unit === "px" || s.unit === "%" || s.unit === "milliseconds"
        ? Math.round(v)
        : Math.round(v * 10) / 10;
    }
    case "text": {
      if (s.id === "theme.accent")
        return /^#[0-9a-f]{6}$/i.test(said) ? said.toLowerCase() : bad("give it as #rrggbb.");
      if (s.id === "start") {
        const m = said.match(/^(new|last|project|app)\b\s*:?\s*(.*)$/i);
        if (!m) return bad('say "new", "last", "project <name>" or "app <id>".');
        const show = m[1].toLowerCase(),
          what = m[2].trim();
        if (show === "new" || show === "last") return { show, project: "", app: "" };
        if (show === "project") {
          const p =
            projectList().find((x) => x.id === what) ||
            projectList().find((x) => x.name.toLowerCase() === what.toLowerCase());
          return p ? { show, project: p.id, app: "" } : bad(`there is no project "${what}" (projects_list).`);
        }
        return what ? { show, project: "", app: what } : bad("say which app (its id).");
      }
      // (A manner: a preset by its id or name, or one of the person's own as the page listed them.)
      if (s.id === "talk.manner") {
        const own = String(browserOf(ctx.chatId)?.["talk.ownManners"] || "")
          .split(";")
          .map((n) => n.trim())
          .filter(Boolean);
        const hit =
          MANNERS.find((m) => m.id === low || m.name.toLowerCase() === low)?.name ||
          own.find((n) => n.toLowerCase() === low);
        return (
          hit ||
          bad(
            `it's one of ${MANNERS.map((m) => m.name).join(", ")}${own.length ? `, or one of the user's own: ${own.join(", ")}` : ""}.`,
          )
        );
      }
      if (said.length > (s.most || 300)) return bad(`it's at most ${s.most} characters.`);
      if (s.id === "theme.brand" && !said) return bad("it needs a name.");
      return said;
    }
  }
  return bad("it can only be read.");
}
const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const sayStart = (v: any) =>
  typeof v === "string"
    ? v
    : v?.show === "project"
      ? `project ${projectList().find((p) => p.id === v.project)?.name || v.project}`
      : v?.show === "app"
        ? `app ${v.app}`
        : v?.show;
const say = (s: SettingDef, v: unknown) =>
  s.id === "start"
    ? sayStart(v)
    : s.id === "theme.preset" && v === ""
      ? "none (changed by hand)"
      : (s.id === "chat.instructions" || s.id === "talk.mannerWords") && typeof v === "string" && v.length > 160
        ? `"${v.slice(0, 160)}…"`
        : sayValue(s, v);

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

const allowed = (s: SettingDef) =>
  s.kind === "bool"
    ? "on or off"
    : s.kind === "installed"
      ? "install or remove"
      : s.kind === "model"
        ? "a model's name or id (models_list), or none"
        : s.choices && s.kind === "choice"
          ? s.choices
              .map(([v, label]) => (String(v).toLowerCase() === label.toLowerCase() ? label : `${label} (${v})`))
              .join(", ")
          : s.kind === "number"
            ? `${s.min} to ${s.max}${s.unit ? ` ${s.unit}` : ""}`
            : s.id === "start"
              ? 'new, last, "project <name>" or "app <id>"'
              : s.kind === "text"
                ? `text, at most ${s.most} characters`
                : "only read";

/** One line of settings_read for a setting and its value now. */
async function line(s: SettingDef, ctx: OwnContext, full: boolean): Promise<string> {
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

// ---- The tools ----------------------------------------------------------------------------------------------------

const problems = tableProblems();
if (problems.length) console.error(`The settings a chat may change aren't offered: ${problems.join("; ")}`);

const read: OwnTool = {
  name: "settings_read",
  label: ["Look at the settings", "Looking at the settings", "Looked at the settings"],
  kinds: ["chat", "code", "talk"],
  risk: "reads",
  about: (a) => text(a.find),
  description:
    'Archmarshal\'s settings a chat may read and change for the user, each with its id, its title and place in Settings, its value now and what it may be. `find` narrows them to those whose id, title or place has these words ("strata", "voice", "theme"). API keys, sign-ins, accounts, servers\' addresses, what apps may use, approvals and what\'s kept from the model are never read or changed by a chat: the answer says where in Settings the user does that.',
  parameters: {
    type: "object",
    properties: { find: str("Words of the setting's name or place (left out: all of them).") },
  },
  run: async (a, ctx) => {
    const q = text(a.find).toLowerCase();
    if (q) {
      const exact = SETTINGS.find((s) => s.id.toLowerCase() === q || s.title.toLowerCase() === q);
      const never = exact ? undefined : neverOf(q);
      if (never) throw new Refused(neverAnswer(never));
    }
    const words = q.split(/\s+/).filter(Boolean);
    const hits = SETTINGS.filter((s) =>
      words.every((w) => `${s.id} ${s.title} ${s.place} ${s.about}`.toLowerCase().includes(w)),
    );
    if (!hits.length)
      throw new Refused(`No setting a chat can read fits "${q}". settings_read without find lists them all.`);
    const lines = await Promise.all(hits.map((s) => line(s, ctx, hits.length <= 8)));
    return {
      text: `${lines.join("\n")}\n\nChange one with setting_change (downloads: download_part). Asked of the user first.`,
    };
  },
};

const change: OwnTool = {
  name: "setting_change",
  label: ["Change a setting", "Changing a setting", "Changed a setting"],
  kinds: ["chat", "code", "talk"],
  risk: "changes Archmarshal",
  about: (a) => text(a.setting),
  description:
    "Changes one of Archmarshal's settings (settings_read lists them, with what each may be). The user is asked first, with the setting's name and the old and new value. Settings kept in the browser are set in the page of this chat. Downloads (language servers, voice) go through download_part. Never for keys, sign-ins, accounts, servers' addresses, what apps may use, approvals or what's kept from the model: refused, with where in Settings the user does it.",
  parameters: {
    type: "object",
    properties: {
      setting: str("The setting's id (from settings_read), or its title."),
      value: str(
        'Its new value, as settings_read says it may be ("on", "off", "128k", "Female voice 2", a model\'s name, a text).',
      ),
    },
    required: ["setting", "value"],
  },
  run: async (a, ctx): Promise<OwnResult | Proposal> => {
    if (problems.length) throw new Refused("Settings can't be changed from a chat right now.");
    const s = settingOf(a.setting);
    if (s.readOnly)
      throw new Refused(`"${s.title}" can only be read. The user does the rest in Settings → ${s.place}.`);
    if (s.risk !== "changes Archmarshal" || s.kind === "installed")
      throw new Refused(`"${s.title}" is a download: use download_part.`);
    const v = await valueOf(s, a.value, ctx),
      was = await readOne(s, ctx).catch(() => undefined);
    if (
      s.id === "voice.input" &&
      !ok(await reach.route("GET", "/api/voice"), "Voice input couldn't be read")[String(v)]?.installed
    )
      throw new Refused(
        `${sayValue(s, v)} isn't downloaded: download it first (download_part voice.${v}), after the user said yes to that.`,
      );
    if (was !== undefined && sameValue(was, s.id === "start" ? sayStart(v) : v))
      return { text: `"${s.title}" is ${say(s, v)} already: nothing to change.` };
    const desktop =
      s.id === "chat.alerts" && v === "desktop"
        ? " (The browser has to allow notifications too: if it hasn't, the user allows them in Settings → Chat.)"
        : "";
    return {
      ask: `Change "${s.title}" (Settings → ${s.place}) from ${was === undefined ? "what it is now" : say(s, was)} to ${say(s, v)}?`,
      go: async () => {
        await writeOne(s, v, ctx);
        return {
          text: `"${s.title}" is ${say(s, v)} now.${desktop}${s.id.startsWith("strata.") && !/hinking$/.test(s.id) && s.id !== "strata.autostart" && s.id !== "strata.keepLoaded" ? " It applies when Strata's model next starts (strata_restart starts it again now, if the user wants)." : ""}`,
        };
      },
    };
  },
};

const download: OwnTool = {
  name: "download_part",
  label: ["Download or remove a part", "Downloading or removing a part", "Downloaded or removed a part"],
  kinds: ["chat", "code", "talk"],
  risk: "changes the computer",
  about: (a) => `${text(a.action)} ${text(a.item) || text(a.part)}`.trim(),
  description:
    'Downloads (installs) or removes a part of Archmarshal that isn\'t there until it\'s wanted: a language server for the code editor (part "lsp" with item its id, from settings_read find "lsp"), a voice-input model ("voice.whisper", "voice.parakeet", "voice.ultra"), or the voices that read answers aloud ("speech.voices"). The user is asked first, with what it is and how big.',
  parameters: {
    type: "object",
    properties: {
      part: {
        type: "string",
        enum: SETTINGS.filter((s) => s.kind === "installed").map((s) => s.id),
        description: "Which part.",
      },
      item: str("For lsp: the language server's id."),
      action: {
        type: "string",
        enum: ["install", "remove"],
        description: "install: download it; remove: delete its files.",
      },
    },
    required: ["part", "action"],
  },
  run: async (a, ctx): Promise<OwnResult | Proposal> => {
    const s = settingOf(a.part);
    if (s.kind !== "installed") throw new Refused(`"${s.title}" isn't a download: use setting_change.`);
    const want =
      a.action === "install"
        ? true
        : a.action === "remove"
          ? false
          : (() => {
              throw new Refused("Say install or remove (action).");
            })();
    const item = text(a.item, 60);
    let what = s.title,
      size = "",
      from = `from huggingface.co${s.id === "speech.kokoro" ? " and github.com" : ""} into Archmarshal's data folder`;
    if (s.id === "lsp") {
      if (!/^[\w-]{1,40}$/.test(item))
        throw new Refused('Say which language server (item): its id, from settings_read with find "lsp".');
      const b: any = await readOne(s, ctx),
        one = (b.servers || []).find((x: any) => x.id === item);
      if (!one) throw new Refused(`There is no language server "${item}". settings_read with find "lsp" lists them.`);
      if (one.source !== "download")
        throw new Refused(
          `${one.name} is a program of the user's own (found on the PATH): Archmarshal doesn't install or remove it.`,
        );
      if (one.installing) return { text: `${one.name} is being installed already.` };
      if (!!one.ready === want) return { text: `${one.name} is ${want ? "installed" : "not installed"} already.` };
      if (want && !b.npm)
        throw new Refused(
          "Installing a language server needs npm (it comes with Node.js), and it isn't on this computer's PATH.",
        );
      what = `the language server for ${one.name}`;
      from = "with npm into Archmarshal's data folder";
    } else {
      const was = await readOne(s, ctx);
      if (was === want) return { text: `${s.title} is ${want ? "downloaded" : "not there"} already.` };
      const speech = s.id.startsWith("speech."),
        b: any = ok(await reach.route("GET", speech ? "/api/voice/speech" : "/api/voice"), "Its size couldn't be read");
      const bytes =
        (s.id === "speech.voices"
          ? b.size
          : s.id === "speech.kokoro"
            ? b.kokoro?.size || 0
            : b[s.id.slice(6)]?.size || 0) + (!b.voiceEngine?.installed ? b.voiceEngine?.size || 0 : 0);
      if (bytes)
        size = ` (about ${Math.round(bytes / 1e6)} MB${!b.voiceEngine?.installed && b.voiceEngine?.size ? ", the voice engine included" : ""})`;
    }
    return {
      ask: want
        ? `Download ${what}${size}, ${from}?`
        : `Remove ${what}? Its files are deleted; it can be downloaded again later.`,
      go: async () => {
        await writeOne(s, want, ctx, item);
        return {
          text: want
            ? s.id === "lsp"
              ? `Installed ${what}.`
              : `The download of ${what} started; Settings → ${s.place} shows how far it is.`
            : `Removed ${what}.`,
        };
      },
    };
  },
};

const defaultModel: OwnTool = {
  name: "model_default",
  label: [
    "Set the model a new chat starts with",
    "Setting the model a new chat starts with",
    "Set the model a new chat starts with",
  ],
  kinds: ["chat", "code", "talk"],
  risk: "changes Archmarshal",
  about: (a) => text(a.model),
  description:
    "Sets the model a new chat starts with (Settings → Chat). The user is asked first. For the model of this chat, use model_switch.",
  parameters: {
    type: "object",
    properties: { model: str('The model\'s name or id (models_list), or "none" for the first that can use tools.') },
    required: ["model"],
  },
  run: (a, ctx) => change.run({ setting: "chat.defaultModel", value: a.model }, ctx),
};

export const settingTools: OwnTool[] = problems.length ? [] : [read, change, download, defaultModel];
/** For tests: the same checks the tools make. */
export const settingsInternals = { readOne, valueOf };
