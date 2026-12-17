// A palette out of a picture's pixels: median cut, then the theme's places filled from the colours found.
import type { ThemeColors } from "../../shared/theme";
import { chroma, hue, mixHex, relLum, rgbToHex } from "./color";
import { enforceAccent, enforceAccentInk, enforceInk, enforceMuted, readable } from "./readable";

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
