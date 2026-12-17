// The languages an email can be translated into, as the person reads them, and the one last used.
import { locale } from "../i18n/format";
import { LANG } from "./places";

/** The languages offered for translating an email into; any other can be typed. */
export const LANGS = [
  "English",
  "German",
  "French",
  "Spanish",
  "Italian",
  "Portuguese",
  "Dutch",
  "Polish",
  "Turkish",
  "Ukrainian",
  "Russian",
  "Arabic",
  "Chinese",
  "Japanese",
  "Korean",
];
export const LANG_CODES: Record<string, string> = {
  English: "en",
  German: "de",
  French: "fr",
  Spanish: "es",
  Italian: "it",
  Portuguese: "pt",
  Dutch: "nl",
  Polish: "pl",
  Turkish: "tr",
  Ukrainian: "uk",
  Russian: "ru",
  Arabic: "ar",
  Chinese: "zh",
  Japanese: "ja",
  Korean: "ko",
};
/** A language as the person reads it: one of ours in the page's language, a typed one as typed. (The model is told the English name.) */
export function langName(name: string) {
  try {
    return LANG_CODES[name]
      ? new Intl.DisplayNames([locale()], { type: "language" }).of(LANG_CODES[name]) || name
      : name;
  } catch {
    return name;
  }
}
/** The language last translated into, else the browser's own. */
export function ownLang() {
  try {
    return (
      localStorage.getItem(LANG) ||
      new Intl.DisplayNames(["en"], { type: "language" }).of(navigator.language.split("-")[0]) ||
      "English"
    );
  } catch {
    return "English";
  }
}
