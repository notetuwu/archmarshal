// The languages the page can be shown in (src/i18n): each one's code and its name in itself, as the picker in
// Settings → Language lists them. Shared, so the table of settings a chat may change (shared/own-settings.ts) offers
// the same ones. English is the source: every other language falls back to it, key by key.
const ALL = [
  { code: "en", name: "English" },
  { code: "de", name: "Deutsch" },
  { code: "es", name: "Español" },
  { code: "fr", name: "Français" },
  { code: "it", name: "Italiano" },
  { code: "pt-BR", name: "Português (Brasil)" },
  { code: "nl", name: "Nederlands" },
  { code: "pl", name: "Polski" },
  { code: "ja", name: "日本語" },
  { code: "zh-CN", name: "简体中文" },
] as const;

export type LanguageCode = (typeof ALL)[number]["code"];
/** The ones whose texts are translated: only these are offered and followed. The others are listed above for when
 *  their files (src/i18n/locales/<code>/) are filled in; add a code here then. */
const READY: LanguageCode[] = ["en"];
export const LANGUAGES = ALL.filter((l) => READY.includes(l.code));
export const LANGUAGE_CODES = LANGUAGES.map((l) => l.code) as LanguageCode[];
export const isLanguage = (v: unknown): v is LanguageCode =>
  typeof v === "string" && (LANGUAGE_CODES as string[]).includes(v);

/** The language of ours closest to what the browser asks for (`navigator.languages`): "de-AT" gives "de", "pt" and
 *  "pt-PT" give "pt-BR", "zh", "zh-SG" and "zh-Hans" give "zh-CN"; none of ours gives English. */
export function bestLanguage(asked: readonly string[]): LanguageCode {
  for (const a of asked) {
    const tag = a.toLowerCase(),
      base = tag.split("-")[0];
    const exact = LANGUAGE_CODES.find((c) => c.toLowerCase() === tag);
    if (exact) return exact;
    if (base === "zh") {
      if (!/-(tw|hk|mo|hant)\b/.test(tag)) return "zh-CN";
      continue;
    }
    const near = LANGUAGE_CODES.find((c) => c.toLowerCase().split("-")[0] === base);
    if (near) return near;
  }
  return "en";
}
