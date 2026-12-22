// Making a theme sent from anywhere whole and safe.
import { cleanLayout } from "./layout";
import { DEFAULT_THEME, PRESETS } from "./presets";
import {
  DEFAULT_WALLPAPER,
  FONTS,
  WALL_POS_CSS,
  type Theme,
  type ThemeColors,
  type WallPos,
  type Wallpaper,
} from "./types";
const HEX = /^#[0-9a-f]{6}$/i;
const WALL_URL = /^\/api\/wallpaper\/(dark|light)\.(jpe?g|png|webp|gif)(\?[^/\s"']*)?$/;
const oneOf = <T extends string>(v: unknown, of: readonly T[], fallback: T): T =>
  of.includes(v as T) ? (v as T) : fallback;
/** A theme with anything missing or odd replaced by the default's. */
export function cleanTheme(t: Partial<Theme> | undefined): Theme {
  const d = DEFAULT_THEME,
    c: Partial<ThemeColors> = t?.colors && typeof t.colors === "object" ? t.colors : {};
  const colors = Object.fromEntries(
    (Object.keys(d.colors) as (keyof ThemeColors)[]).map((k) => [
      k,
      typeof c[k] === "string" && HEX.test(c[k]!) ? c[k]! : d.colors[k],
    ]),
  ) as unknown as ThemeColors;
  const num = (v: unknown, lo: number, hi: number, fallback: number) =>
    Number.isFinite(Number(v)) && v !== null && v !== "" ? Math.min(hi, Math.max(lo, Number(v))) : fallback;
  const w = t?.wallpaper && typeof t.wallpaper === "object" ? t.wallpaper : ({} as Partial<Wallpaper>);
  const wallpaper: Wallpaper = {
    dark: typeof w.dark === "string" && WALL_URL.test(w.dark) ? w.dark : "",
    light: typeof w.light === "string" && WALL_URL.test(w.light) ? w.light : "",
    strength: num(w.strength, 0, 100, DEFAULT_WALLPAPER.strength),
    blur: num(w.blur, 0, 24, DEFAULT_WALLPAPER.blur),
    fit: oneOf(w.fit, ["cover", "contain", "tile"] as const, DEFAULT_WALLPAPER.fit),
    pos: oneOf(w.pos, Object.keys(WALL_POS_CSS) as WallPos[], DEFAULT_WALLPAPER.pos),
  };
  return {
    preset:
      typeof t?.preset === "string" && (t.preset === "" || t.preset in PRESETS) ? t.preset : t?.colors ? "" : d.preset,
    scheme: t?.scheme === "light" ? "light" : t?.scheme === "dark" ? "dark" : d.scheme,
    colors,
    font: t?.font && t.font in FONTS ? t.font : d.font,
    fontSize: num(t?.fontSize, 12, 18, d.fontSize),
    radius: num(t?.radius, 0, 20, d.radius),
    density: t?.density === "compact" || t?.density === "roomy" || t?.density === "cozy" ? t.density : d.density,
    brand: typeof t?.brand === "string" && t.brand.trim() ? t.brand.trim().slice(0, 30) : d.brand,
    tagline: typeof t?.tagline === "string" ? t.tagline.slice(0, 80) : d.tagline,
    wallpaper,
    layout: cleanLayout(t?.layout),
  };
}
