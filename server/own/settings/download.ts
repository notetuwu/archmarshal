// Downloading or removing a part (download_part) and the model a new chat starts with (model_default).
import { SETTINGS } from "../../../shared/own-settings";
import { reach } from "../reach";
import type { OwnResult, OwnTool, Proposal } from "../tools";
import { Refused } from "../where";
import { text, str } from "./browser";
import { settingOf } from "./which";
import { readOne, ok } from "./read-one";
import { writeOne } from "./write-one";
import { change } from "./read-change";

export const download: OwnTool = {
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

export const defaultModel: OwnTool = {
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
