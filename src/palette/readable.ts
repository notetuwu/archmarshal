// Readability for themes: colours nudged until text on them passes the WCAG ratios, the pairs checked, a whole
// theme fixed.
import i18n from "i18next";
import type { ThemeColors } from "../../shared/theme";
import { contrast, mixHex, relLum } from "./color";

/** Nudge a colour towards the end that can carry text — light for a dark theme, but the other way when only it
 *  reaches (a mid-grey background lets dark text pass and light text never can) — until it passes `need` against `on`;
 *  `from` when there's nothing to work with, `fallback` when even that isn't a colour. What comes back always passes:
 *  the end itself is chosen to, and is what an unfinished nudge falls back to. */
export function readable(
  from: string | undefined,
  on: string,
  need: number,
  scheme: "dark" | "light",
  fallback: string,
): string {
  let c = from && /^#[0-9a-f]{6}$/i.test(from) ? from : fallback;
  const light = "#ffffff",
    dark = "#000000";
  const toward = contrast(light, on) >= need ? (contrast(dark, on) >= need && scheme === "light" ? dark : light) : dark;
  for (let i = 0; i < 14 && contrast(c, on) < need; i++) c = mixHex(c, toward, 0.14);
  return contrast(c, on) < need ? toward : c;
}
/** Text stays readable on the background and on the panels. */
export function enforceInk(c: ThemeColors): ThemeColors {
  const dark = relLum(c.bg) < 0.5;
  c.ink = readable(c.ink, c.bg, 4.5, dark ? "dark" : "light", dark ? "#f2f1ee" : "#1c1b1a");
  // and on panels too (they're a step from the background, so check against both).
  if (contrast(c.ink, c.panel) < 4.5) c.ink = readable(c.ink, c.panel, 4.5, dark ? "dark" : "light", c.ink);
  return c;
}
export function enforceMuted(c: ThemeColors): ThemeColors {
  const dark = relLum(c.bg) < 0.5;
  c.muted = readable(mixHex(c.ink, c.bg, 0.38), c.bg, 4.5, dark ? "dark" : "light", c.ink);
  return c;
}
/** The accent stands out from the background and from the panels. */
export function enforceAccent(c: ThemeColors): ThemeColors {
  const dark = relLum(c.bg) < 0.5;
  c.accent = readable(c.accent, c.bg, 3, dark ? "dark" : "light", c.accent);
  if (contrast(c.accent, c.panel) < 3) c.accent = readable(c.accent, c.panel, 3, dark ? "dark" : "light", c.accent);
  return c;
}
/** Text on the accent: whichever of white and near-black reads better — and the accent moved towards the darker or
 *  lighter side when neither does. */
export function enforceAccentInk(c: ThemeColors): string {
  const light = "#ffffff",
    darkInk = "#141210";
  const best = () => (contrast(light, c.accent) >= contrast(darkInk, c.accent) ? light : darkInk);
  const worst = () => Math.max(contrast(light, c.accent), contrast(darkInk, c.accent));
  if (worst() >= 4.5) return best();
  const towardDark = contrast(light, c.accent) > contrast(darkInk, c.accent); // white reads better: darken the accent
  for (let i = 0; i < 14 && worst() < 4.5; i++) c.accent = mixHex(c.accent, towardDark ? "#000000" : "#ffffff", 0.12);
  return best();
}

/** The pairs that carry text, with what each needs. The Theme page shows these and offers to fix a failing one.
 *  (`label` is read in the language shown: a whole key of the `common` texts each.) */
const CHECK_KEYS: { labelKey: string; a: keyof ThemeColors; b: keyof ThemeColors; need: number }[] = [
  { labelKey: "contrast.inkOnBg", a: "ink", b: "bg", need: 4.5 },
  { labelKey: "contrast.inkOnPanel", a: "ink", b: "panel", need: 4.5 },
  { labelKey: "contrast.mutedOnBg", a: "muted", b: "bg", need: 4.5 },
  { labelKey: "contrast.accentOnBg", a: "accent", b: "bg", need: 3 },
  { labelKey: "contrast.inkOnAccent", a: "accentInk", b: "accent", need: 4.5 },
];
export const CHECKS: { label: string; a: keyof ThemeColors; b: keyof ThemeColors; need: number }[] = CHECK_KEYS.map(
  ({ labelKey, ...k }) =>
    Object.defineProperty(
      { ...k } as { label: string; a: keyof ThemeColors; b: keyof ThemeColors; need: number },
      "label",
      { get: () => i18n.t(labelKey, { ns: "common" }), enumerable: true },
    ),
);
export function contrastReport(c: ThemeColors) {
  return CHECKS.map((k) => {
    const ratio = contrast(c[k.a], c[k.b]);
    return { ...k, ratio, ok: ratio >= k.need };
  });
}
/** Every failing pair fixed: the text colours nudged until they pass (the accent's own hue kept as far as it can). */
export function fixColors(input: ThemeColors, scheme: "dark" | "light"): ThemeColors {
  const c = { ...input };
  enforceInk(c);
  enforceMuted(c);
  enforceAccent(c);
  c.accentInk = enforceAccentInk(c);
  c.ok = readable(c.ok, c.bg, 3, scheme, c.ok);
  c.warn = readable(c.warn, c.bg, 3, scheme, c.warn);
  return c;
}
