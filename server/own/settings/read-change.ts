// Reading the settings (settings_read) and changing one (setting_change).
import { neverAnswer, SETTINGS, sayValue } from "../../../shared/own-settings";
import { reach } from "../reach";
import type { OwnResult, OwnTool, Proposal } from "../tools";
import { Refused } from "../where";
import { text, str } from "./browser";
import { neverOf, line, problems, settingOf } from "./which";
import { valueOf, sameValue, sayStart, say } from "./value";
import { readOne, ok } from "./read-one";
import { writeOne } from "./write-one";

export const read: OwnTool = {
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

export const change: OwnTool = {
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
