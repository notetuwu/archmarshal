// The page's languages (docs/i18n.md): i18next with the texts in src/i18n/locales/<language>/<namespace>.json.
// English is bundled with the page; another language's files are their own small chunks, loaded when it's chosen.
// `startI18n` runs before React's first render (src/main.tsx), so the first paint is already in the chosen language.
// The choice is this browser's (localStorage "portal-language"); with none, the browser's own language when it's
// one of ours, else English. It sets <html lang>, and every open tab follows a change made in another.
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { useSyncExternalStore } from "react";
import { bestLanguage, isLanguage, LANGUAGES, type LanguageCode } from "../../shared/languages";

export { LANGUAGES, type LanguageCode };
export { i18n };

/** One file per area of the page; `common` is the default. An area's texts go only into its own file. */
export const NAMESPACES = [
  "common",
  "chat",
  "settings",
  "code",
  "codeTools",
  "projects",
  "mail",
  "voice",
  "drive",
  "share",
] as const;
export type Namespace = (typeof NAMESPACES)[number];

const KEY = "portal-language";
type Texts = Record<string, unknown>;

// English, in the page itself; the others, a chunk per file, fetched on demand.
const english = import.meta.glob<Texts>("./locales/en/*.json", { eager: true, import: "default" });
const others = import.meta.glob<Texts>(["./locales/*/*.json", "!./locales/en/*.json"], { import: "default" });
const nsOf = (path: string) => path.slice(path.lastIndexOf("/") + 1, -".json".length);

const loaded = new Set<string>(["en"]);
/** A language's files, added to i18next once (a namespace it has no file for falls back to English). */
async function load(code: LanguageCode) {
  if (loaded.has(code)) return;
  const files = Object.entries(others).filter(([path]) => path.startsWith(`./locales/${code}/`));
  await Promise.all(
    files.map(async ([path, get]) => {
      i18n.addResourceBundle(code, nsOf(path), await get(), true, true);
    }),
  );
  loaded.add(code);
}

/** The language kept in this browser, else the browser's own when it's one of ours, else English. */
function chosen(): LanguageCode {
  try {
    const kept = localStorage.getItem(KEY);
    if (isLanguage(kept)) return kept;
  } catch {
    /* storage blocked */
  }
  return bestLanguage(
    typeof navigator === "undefined"
      ? []
      : navigator.languages?.length
        ? navigator.languages
        : [navigator.language || "en"],
  );
}

const said = new Set<string>();
/** Starts i18next in the chosen language, its files loaded first. Call once, before rendering. */
export async function startI18n() {
  const first = chosen();
  await i18n.use(initReactI18next).init({
    resources: { en: Object.fromEntries(Object.entries(english).map(([path, texts]) => [nsOf(path), texts])) },
    lng: "en",
    fallbackLng: "en",
    supportedLngs: LANGUAGES.map((l) => l.code),
    load: "currentOnly",
    ns: [...NAMESPACES],
    defaultNS: "common",
    initAsync: false,
    // React escapes what it renders; escaping here too would show "&amp;".
    interpolation: { escapeValue: false },
    react: { useSuspense: false },
    // While developing, a key that isn't in English (nor the language shown) is said once in the console.
    saveMissing: import.meta.env.DEV,
    missingKeyHandler: (_lngs, ns, key) => {
      const k = `${ns}:${key}`;
      if (!said.has(k)) {
        said.add(k);
        console.warn(`[i18n] missing key ${k} (add it to src/i18n/locales/en/${ns}.json)`);
      }
    },
  });
  i18n.on("languageChanged", (lng) => {
    document.documentElement.lang = lng;
  });
  document.documentElement.lang = "en";
  if (first !== "en") {
    await load(first);
    await i18n.changeLanguage(first);
  }
  // Another tab picked a language: this one follows.
  addEventListener("storage", (e) => {
    if (e.key === KEY && isLanguage(e.newValue) && e.newValue !== i18n.language) void show(e.newValue);
  });
}

async function show(code: LanguageCode) {
  await load(code);
  await i18n.changeLanguage(code);
}

/** Shows the page in `code` and keeps the choice in this browser (and so in its other tabs). */
export async function setLanguage(code: LanguageCode) {
  if (!isLanguage(code)) return;
  try {
    localStorage.setItem(KEY, code);
  } catch {
    /* storage blocked: this tab only */
  }
  await show(code);
}

/** The language shown now (a code of LANGUAGES). */
export const currentLanguage = (): LanguageCode => (isLanguage(i18n.language) ? i18n.language : "en");

const subscribe = (f: () => void) => {
  i18n.on("languageChanged", f);
  return () => {
    i18n.off("languageChanged", f);
  };
};
/** The language shown now, re-rendering when it changes (`useTranslation` does this too; this is for a component that
 *  formats or picks without texts of its own). */
export const useLanguage = () => useSyncExternalStore(subscribe, currentLanguage);

/** Calls `f` whenever the language changes: for a module outside React that keeps words it made (docs/i18n.md). */
export const onLanguage = (f: (code: LanguageCode) => void) => subscribe(() => f(currentLanguage()));
