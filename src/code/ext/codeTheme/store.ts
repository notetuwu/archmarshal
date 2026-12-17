// The code colours (Settings → Code editor → Code colours): which theme colours the code, whether its background
// and the editor's other colours come with it, and what that means for the page. Remembered in the browser. A named
// theme's colours come from its VS Code file (data.ts, fetched when first needed), read as VS Code reads
// it (match.ts); this file turns them into the page's styles: a class per colour the code uses, the
// editor's own colours as variables, and the colours of the code blocks in the chat (CodeBlock.tsx) and of the steps'
// diffs, which follow the chosen theme too. The editor's side is editor.ts.
import i18n from "i18next";
import { useSyncExternalStore } from "react";
import { kept } from "../../files";
import { matcher, type Matcher, type ThemeData } from "./match";
import { buildOwn, cleanOwn, isDark, type OwnTheme } from "./own";
import { CODE_THEMES, type CodeThemeChoice } from "./list";
import { applyTheme } from "./page";

export { CODE_THEMES, type CodeThemeChoice } from "./list";
export { classOf } from "./looks";
export { SAMPLE, sampleKind, sampleStack, type SampleToken } from "./sample";

// ---- Themes of the person's own (own.ts): kept in the browser, each one of the themes above with changes ----
const OWN_KEY = "code-themes-own";
let own: OwnTheme[] = (kept.get<unknown[]>(OWN_KEY, []) || [])
  .flatMap((v) => {
    const t = cleanOwn(
      v,
      CODE_THEMES.map((x) => x.id),
    );
    return t ? [t] : [];
  })
  .slice(0, 40);
export const ownThemes = () => own;
/** Whether one of the person's own is a dark theme: by its background, its own or the one it started from. */
const ownKind = (t: OwnTheme): "dark" | "light" =>
  t.ui.bg ? (isDark(t.ui.bg) ? "dark" : "light") : CODE_THEMES.find((x) => x.id === t.base)?.kind || "dark";
/** Every theme there is to choose: the ones that come with the app, then the person's own. */
export const allThemes = (): { id: string; name: string; kind: "dark" | "light"; own?: true }[] => [
  ...CODE_THEMES,
  ...own.map((t) => ({
    id: t.id,
    name: t.name.trim() || i18n.t("codeTools:themes.unnamed"),
    kind: ownKind(t),
    own: true as const,
  })),
];
export const themeName = (id: string) => allThemes().find((t) => t.id === id)?.name || i18n.t("codeTools:themes.app");

const KEY = "code-theme";
const clean = (v: Partial<CodeThemeChoice> | null): CodeThemeChoice => ({
  id:
    typeof v?.id === "string" && (CODE_THEMES.some((t) => t.id === v.id) || own.some((t) => t.id === v.id)) ? v.id : "",
  surface: v?.surface !== false,
});
let now = clean(kept.get<Partial<CodeThemeChoice> | null>(KEY, null));
let themes: Record<string, ThemeData> | null = null;
let loading: Promise<Record<string, ThemeData>> | null = null;
let failed = false;
const listeners = new Set<() => void>();
let version = 0;
const tell = () => {
  version++;
  for (const l of listeners) l();
};

/** The themes' colours, fetched once. */
export function loadThemes(): Promise<Record<string, ThemeData>> {
  if (themes) return Promise.resolve(themes);
  return (loading ||= import("./data").then(
    (m) => {
      themes = m.THEMES;
      failed = false;
      apply();
      tell();
      return themes;
    },
    (e) => {
      loading = null;
      failed = true;
      tell();
      throw e;
    },
  ));
}
export const codeTheme = () => now;
/** Chooses a theme or switches its background on or off; every editor and code block follows at once. */
export function setCodeTheme(next: Partial<CodeThemeChoice>) {
  now = clean({ ...now, ...next });
  kept.set(KEY, now);
  apply();
  tell();
  if (now.id && !themes) loadThemes().catch(() => {});
}
/** What Settings shows: the choice, the themes' colours once they're here, and whether fetching them failed. */
export function useCodeTheme() {
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
  );
  return { choice: now, themes, failed, own };
}

/** Saves one of the person's own themes (a new one, or one that changed): everything that shows it follows at once. */
export function saveOwn(t: OwnTheme) {
  const clean = cleanOwn(
    t,
    CODE_THEMES.map((x) => x.id),
  );
  if (!clean) return;
  own = own.some((x) => x.id === clean.id)
    ? own.map((x) => (x.id === clean.id ? clean : x))
    : [...own, clean].slice(0, 40);
  kept.set(OWN_KEY, own);
  matchers.delete(clean.id);
  if (now.id === clean.id) apply();
  tell();
}
/** A new theme of the person's own that starts as a copy of `from` (a theme of the app's, or one of their own). */
export function newOwn(from: string, name?: string): OwnTheme {
  const was = own.find((x) => x.id === from),
    base = was?.base || (CODE_THEMES.some((x) => x.id === from) ? from : "one-dark");
  const names = new Set(allThemes().map((x) => x.name)),
    stem = name || i18n.t("codeTools:themes.copyName", { name: was ? was.name : themeName(base) });
  let called = stem;
  for (let n = 2; names.has(called); n++) called = `${stem} ${n}`;
  const t: OwnTheme = {
    id: `own-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name: called.slice(0, 40),
    base,
    kinds: structuredClone(was?.kinds || {}),
    ui: { ...(was?.ui || {}) },
  };
  saveOwn(t);
  return t;
}
/** Throws one of them away; when it was the one in use, the theme it started from is. */
export function removeOwn(id: string) {
  const t = own.find((x) => x.id === id);
  if (!t) return;
  own = own.filter((x) => x.id !== id);
  kept.set(OWN_KEY, own);
  matchers.delete(id);
  if (now.id === id) setCodeTheme({ id: t.base });
  else tell();
}
/** Tells when anything changes (the editors listen). */
export function onCodeTheme(f: () => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

const matchers = new Map<string, Matcher>();
export function matcherOf(id: string): Matcher | null {
  // (One of the person's own: the theme it started from, with its changes.)
  const mine = own.find((x) => x.id === id),
    from = themes?.[mine ? mine.base : id];
  const t = mine && from ? buildOwn(from, mine) : from;
  if (!t) return null;
  let m = matchers.get(id);
  if (!m) matchers.set(id, (m = matcher(t)));
  return m;
}
/** The theme the editors colour code with now (null: the app's own colours, or the theme isn't fetched yet). */
export const activeMatcher = () => (now.id ? matcherOf(now.id) : null);
/** Puts the chosen theme on the page. */
function apply() {
  applyTheme(activeMatcher(), now);
}
/** How many colours brackets cycle through in the theme. */
export const bracketColours = () => activeMatcher()?.ui.brackets.length || 0;

// The saved choice is put on the page as soon as the page starts (the chat's code blocks need it too), and again
// when the app's theme changes (the colours it falls back on).
if (now.id) loadThemes().catch(() => {});
new MutationObserver(() => {
  if (now.id && themes) apply();
}).observe(document.documentElement, { attributes: true, attributeFilter: ["data-scheme", "style", "class"] });
