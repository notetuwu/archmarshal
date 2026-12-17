// The person's own manners: made (from the one in use), changed, deleted, and picked by name (a chat's setting_change).
import i18n from "i18next";
import { MANNERS, NAME_MOST, OWN_COUNT, OWN_MOST } from "../../../shared/manner";
import { ownInUse, setTalkPrefs, talkPrefs, type OwnManner } from "./prefs";
import { presetName } from "./presets";

/** A name not taken by a preset or another of theirs ("Butler (mine)", "Butler (mine 2)"). */
function freeName(want: string, but = ""): string {
  const prefs = talkPrefs();
  const taken = (n: string) =>
    MANNERS.some((m) => m.name.toLowerCase() === n.toLowerCase()) ||
    prefs.own.some((m) => m.id !== but && m.name.toLowerCase() === n.toLowerCase());
  const base = want.trim().slice(0, NAME_MOST - 4) || i18n.t("voice:manner.defaultName");
  if (!taken(base)) return base;
  for (let i = 2; ; i++) if (!taken(`${base} ${i}`)) return `${base} ${i}`;
}
/** A new manner of their own, starting from the words of the one in use (or `text`), and used. Undefined: there are as
 *  many as can be kept. */
export function newOwnManner(text?: string): OwnManner | undefined {
  const prefs = talkPrefs();
  if (prefs.own.length >= OWN_COUNT) return undefined;
  const own = ownInUse(prefs),
    preset = MANNERS.find((m) => m.id === prefs.manner);
  const m: OwnManner = {
    id: Math.random().toString(36).slice(2, 10),
    name: freeName(
      own
        ? i18n.t("voice:manner.copyName", { name: own.name })
        : preset && preset.id !== "plain"
          ? i18n.t("voice:manner.ownName", { name: presetName(preset) })
          : i18n.t("voice:manner.defaultName"),
    ),
    text: (text ?? own?.text ?? preset?.text ?? "").slice(0, OWN_MOST),
  };
  setTalkPrefs({ own: [...prefs.own, m], manner: `own:${m.id}` });
  return m;
}
/** Changes one of their own. */
export function changeOwnManner(id: string, patch: Partial<Pick<OwnManner, "name" | "text">>) {
  const prefs = talkPrefs();
  setTalkPrefs({
    own: prefs.own.map((m) =>
      m.id !== id
        ? m
        : {
            ...m,
            ...(patch.text !== undefined ? { text: patch.text.slice(0, OWN_MOST) } : {}),
            ...(patch.name !== undefined ? { name: patch.name.slice(0, NAME_MOST) } : {}),
          },
    ),
  });
}
/** Deletes one of their own; the conversation goes back to Plain if it was in use. */
export function deleteOwnManner(id: string) {
  const prefs = talkPrefs();
  setTalkPrefs({
    own: prefs.own.filter((m) => m.id !== id),
    ...(prefs.manner === `own:${id}` ? { manner: "plain" } : {}),
  });
}
/** Picks a manner by its name or a preset's id (a chat's setting_change). */
export function pickManner(name: string) {
  const prefs = talkPrefs();
  const low = name.trim().toLowerCase(),
    preset = MANNERS.find((m) => m.id === low || m.name.toLowerCase() === low),
    own = prefs.own.find((m) => m.name.toLowerCase() === low);
  if (preset || own) setTalkPrefs({ manner: preset ? preset.id : `own:${own!.id}` });
}
/** The words of their own manner in use; with a preset in use, a manner of their own is made of them. */
export function setOwnWords(text: string) {
  const prefs = talkPrefs();
  const own = ownInUse(prefs);
  if (own) changeOwnManner(own.id, { text });
  else newOwnManner(text);
}
