// The manner presets as the page shows them (their names, lines and samples in the person's language), and what a turn
// tells the server of the manner in use.
import i18n from "i18next";
import { MANNERS, sampleOf, type MannerPreset, type MannerTurn } from "../../../shared/manner";
import { ownInUse, type TalkPrefs } from "./prefs";

/** A preset's name, line and sample as the page shows them, by its id (shared/manner.ts keeps the English the model reads). */
const PRESET_KEYS: Record<string, { name: string; about: string; sample: string; sampleAddressed: string }> = {
  plain: {
    name: "manner.presets.plain.name",
    about: "manner.presets.plain.about",
    sample: "manner.presets.plain.sample",
    sampleAddressed: "manner.presets.plain.sampleAddressed",
  },
  butler: {
    name: "manner.presets.butler.name",
    about: "manner.presets.butler.about",
    sample: "manner.presets.butler.sample",
    sampleAddressed: "manner.presets.butler.sampleAddressed",
  },
  friendly: {
    name: "manner.presets.friendly.name",
    about: "manner.presets.friendly.about",
    sample: "manner.presets.friendly.sample",
    sampleAddressed: "manner.presets.friendly.sampleAddressed",
  },
  terse: {
    name: "manner.presets.terse.name",
    about: "manner.presets.terse.about",
    sample: "manner.presets.terse.sample",
    sampleAddressed: "manner.presets.terse.sampleAddressed",
  },
  teacher: {
    name: "manner.presets.teacher.name",
    about: "manner.presets.teacher.about",
    sample: "manner.presets.teacher.sample",
    sampleAddressed: "manner.presets.teacher.sampleAddressed",
  },
  wry: {
    name: "manner.presets.wry.name",
    about: "manner.presets.wry.about",
    sample: "manner.presets.wry.sample",
    sampleAddressed: "manner.presets.wry.sampleAddressed",
  },
};
export const presetName = (m: MannerPreset) =>
  PRESET_KEYS[m.id] ? i18n.t(PRESET_KEYS[m.id].name, { ns: "voice" }) : m.name;
export const presetAbout = (m: MannerPreset) =>
  PRESET_KEYS[m.id] ? i18n.t(PRESET_KEYS[m.id].about, { ns: "voice" }) : m.about;
/** What "Play sample" says, with how it addresses the person. */
export const presetSample = (m: MannerPreset, address: string) =>
  !PRESET_KEYS[m.id]
    ? sampleOf(m, address)
    : address.trim()
      ? i18n.t(PRESET_KEYS[m.id].sampleAddressed, { ns: "voice", address: address.trim() })
      : i18n.t(PRESET_KEYS[m.id].sample, { ns: "voice" });
/** The manner in use, by its name as the page shows it. */
export const shownMannerName = (p: TalkPrefs) => {
  const preset = MANNERS.find((x) => x.id === p.manner);
  return ownInUse(p)?.name || (preset ? presetName(preset) : i18n.t("voice:manner.presets.plain.name"));
};
/** What a turn tells the server of the manner (none: Plain, nobody addressed). */
export const mannerTurn = (p: TalkPrefs): MannerTurn | undefined => {
  const own = ownInUse(p),
    address = p.address.trim();
  if (!own && p.manner === "plain" && !address) return undefined;
  return own
    ? { preset: "plain", own: own.text, name: own.name, ...(address ? { address } : {}) }
    : { preset: p.manner, ...(address ? { address } : {}) };
};
