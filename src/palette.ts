// A theme made from a picture: its colours picked out (a median-cut palette over the pixels), told apart into the
// theme's places — the accent the liveliest colour, the surfaces from the picture's own tones — with every pair that
// carries text checked for readability (the WCAG ratios) and nudged until it passes. Pure functions over pixel data,
// so they can be tried without a browser.
import i18n from "i18next";
import type { ThemeColors } from "../shared/theme";

// ---------- colour maths ----------

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
export function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) =>
    Math.round(Math.max(0, Math.min(255, v)))
      .toString(16)
      .padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}
/** a mixed with b by `t` (0: all a, 1: all b), in sRGB. */
export function mixHex(a: string, b: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(a),
    [r2, g2, b2] = hexToRgb(b);
  return rgbToHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}
/** Relative luminance (WCAG): 0 black, 1 white. */
export function relLum(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** The WCAG contrast ratio between two colours: 1 up to 21. */
export function contrast(a: string, b: string): number {
  const [x, y] = [relLum(a), relLum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
function toHsl(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min,
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
/** How colourful a colour is (0 grey, 1 vivid). */
const chroma = (hex: string) => toHsl(hex)[1];
const hue = (hex: string) => toHsl(hex)[0];

// ---------- making a palette out of pixels ----------

type Px = { r: number; g: number; b: number };
type Bucket = { hex: string; n: number };
const avg = (g: Px[]) => {
  const n = g.length,
    s = g.reduce((a, p) => ({ r: a.r + p.r, g: a.g + p.g, b: a.b + p.b }), { r: 0, g: 0, b: 0 });
  return rgbToHex(s.r / n, s.g / n, s.b / n);
};

/** Median cut: split the largest group at the middle of its widest channel until `k` groups are left, and take each
 *  group's average. Good enough for "what colours are in this picture", and quick. */
function medianCut(px: Px[], k: number): Bucket[] {
  let groups: Px[][] = [px];
  while (groups.length < k) {
    groups.sort((a, b) => b.length - a.length);
    const g = groups.shift()!;
    if (g.length < 2) {
      groups.unshift(g);
      break;
    }
    const span = ([0, 1, 2] as const).map((i) => {
      const key = (["r", "g", "b"] as const)[i];
      const v = g.map((p) => p[key]).sort((a, b) => a - b);
      return v[v.length >> 1] - v[0];
    });
    const key = (["r", "g", "b"] as const)[span.indexOf(Math.max(...span))];
    g.sort((a, b) => a[key] - b[key]);
    const mid = g.length >> 1;
    groups.push(g.slice(0, mid), g.slice(mid));
  }
  return groups.filter((g) => g.length).map((g) => ({ hex: avg(g), n: g.length }));
}

/** What the picture says the theme should be: its scheme (dark picture, dark theme) and the whole set of colours. */
export function paletteFromPixels(
  data: Uint8ClampedArray,
  w: number,
  h: number,
): { colors: ThemeColors; scheme: "dark" | "light" } {
  const px: Px[] = [];
  let lum = 0,
    n = 0;
  // Every so often (the picture can be millions of pixels; a few thousand say as much).
  const step = Math.max(1, Math.floor((w * h) / 20000));
  for (let i = 0; i < w * h; i += step) {
    px.push({ r: data[i * 4], g: data[i * 4 + 1], b: data[i * 4 + 2] });
    lum += (0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2]) / 255;
    n++;
  }
  const scheme: "dark" | "light" = lum / n < 0.42 ? "dark" : "light";
  const groups = medianCut(px, 14);
  const total = groups.reduce((a, g) => a + g.n, 0) || 1;
  const share = (g: Bucket) => g.n / total;
  const neutrals = groups.filter((g) => chroma(g.hex) < 0.16).sort((a, b) => relLum(a.hex) - relLum(b.hex));
  const kept = neutrals.filter((g) => share(g) >= 0.02);

  // The surfaces from the picture's own tones: an anchor neutral, pulled to the scheme's end and stepped from.
  const anchor =
    (kept.length ? kept : neutrals).sort((a, b) => b.n - a.n)[0]?.hex ?? (scheme === "dark" ? "#1a1c22" : "#f2f1ee");
  const colors: ThemeColors = {
    bg: scheme === "dark" ? mixHex(anchor, "#000000", 0.45) : mixHex(anchor, "#ffffff", 0.55),
    sidebar: scheme === "dark" ? "" : mixHex(anchor, "#000000", 0.06),
    panel: "",
    field: "",
    ink: "",
    muted: "",
    line: "",
    accent: "",
    accentInk: "",
    ok: "",
    warn: "",
  };
  colors.sidebar = scheme === "dark" ? mixHex(colors.bg, "#000000", 0.3) : colors.sidebar;
  colors.panel = scheme === "dark" ? mixHex(colors.bg, "#ffffff", 0.07) : mixHex(colors.bg, "#000000", 0.03);
  colors.field = scheme === "dark" ? mixHex(colors.panel, "#ffffff", 0.08) : mixHex(colors.panel, "#000000", 0.045);
  colors.ink = scheme === "dark" ? mixHex(colors.bg, "#ffffff", 0.93) : mixHex(colors.bg, "#141210", 0.93);
  enforceInk(colors);
  enforceMuted(colors);
  colors.line = mixHex(colors.bg, colors.ink, scheme === "dark" ? 0.16 : 0.2);

  // The accent: the liveliest colour with enough of the picture behind it, made readable on the surfaces.
  const lively = groups
    .filter((g) => chroma(g.hex) >= 0.22 && share(g) >= 0.015 && relLum(g.hex) > 0.02 && relLum(g.hex) < 0.98)
    .sort((a, b) => chroma(b.hex) * Math.sqrt(share(b)) - chroma(a.hex) * Math.sqrt(share(a)));
  colors.accent = lively[0]?.hex ?? (scheme === "dark" ? "#7aa2f7" : "#3b5bdb");
  enforceAccent(colors);
  colors.accentInk = enforceAccentInk(colors);

  // Good and warning: a green and an amber from the picture if it has them, else the presets' own.
  const greenish = groups.find(
    (g) => share(g) >= 0.01 && hue(g.hex) >= 85 && hue(g.hex) <= 165 && chroma(g.hex) >= 0.2,
  );
  const amberish = groups.find(
    (g) => share(g) >= 0.01 && hue(g.hex) >= 25 && hue(g.hex) <= 62 && chroma(g.hex) >= 0.25,
  );
  colors.ok = readable(greenish?.hex, colors.bg, 3, scheme, scheme === "dark" ? "#6cc890" : "#217a49");
  colors.warn = readable(amberish?.hex, colors.bg, 3, scheme, scheme === "dark" ? "#e6a640" : "#b26a00");
  return { colors, scheme };
}

// ---------- readability ----------

/** Nudge a colour towards the end that can carry text — light for a dark theme, but the other way when only it
 *  reaches (a mid-grey background lets dark text pass and light text never can) — until it passes `need` against `on`;
 *  `from` when there's nothing to work with, `fallback` when even that isn't a colour. What comes back always passes:
 *  the end itself is chosen to, and is what an unfinished nudge falls back to. */
function readable(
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

// ---------- from a file or an image ----------

/** The picture shrunk onto a canvas and its pixels handed to paletteFromPixels; the shrunk picture comes back as a
 *  thumbnail to show beside the proposal. */
export function pickFromImage(img: HTMLImageElement): { colors: ThemeColors; scheme: "dark" | "light"; thumb: string } {
  const w = Math.max(1, Math.min(160, img.naturalWidth || img.width)),
    scale = w / (img.naturalWidth || img.width || 1);
  const h = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);
  const { colors, scheme } = paletteFromPixels(ctx.getImageData(0, 0, w, h).data, w, h);
  return { colors, scheme, thumb: cv.toDataURL("image/png") };
}
export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(i18n.t("contrast.openError", { ns: "common" })));
    img.src = src;
  });
}
export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error(i18n.t("contrast.readError", { ns: "common" })));
    r.readAsDataURL(file);
  });
}
