// The shape of a theme (colours, fonts, the picture behind) and the words for its parts.
import type { Layout } from "./layout";

export interface ThemeColors {
  bg: string;
  sidebar: string;
  panel: string;
  field: string;
  ink: string;
  muted: string;
  line: string;
  accent: string;
  accentInk: string;
  ok: string;
  warn: string;
}
/** A picture behind the portal's own surfaces (Settings → Theme). The pictures are kept on the server (data/) and
 *  served from /api/wallpaper/…; a scheme shows the picture of its own when one is set. Only the portal has the
 *  picture: an app's page inside it stays opaque, with its own look. */
export interface Wallpaper {
  /** The address of the picture for each kind ("" when none is set). */
  dark: string;
  light: string;
  /** How much of it shows: the surfaces are mixed with transparency by this (0: nothing shows, 100: most of it). */
  strength: number;
  /** Blur in pixels (0–24), so text stays readable over a busy picture. */
  blur: number;
  fit: "cover" | "contain" | "tile";
  pos: WallPos;
}
export type WallPos =
  "center" | "top" | "bottom" | "left" | "right" | "top left" | "top right" | "bottom left" | "bottom right";
export const WALL_POS_CSS: Record<WallPos, string> = {
  center: "center",
  top: "center top",
  bottom: "center bottom",
  left: "left center",
  right: "right center",
  "top left": "left top",
  "top right": "right top",
  "bottom left": "left bottom",
  "bottom right": "right bottom",
};
export const DEFAULT_WALLPAPER: Wallpaper = { dark: "", light: "", strength: 55, blur: 0, fit: "cover", pos: "center" };

export interface Theme {
  /** The preset it started from ("" once changed by hand). */
  preset: string;
  scheme: "dark" | "light";
  colors: ThemeColors;
  font: FontKey;
  fontSize: number;
  radius: number;
  density: "compact" | "cozy" | "roomy";
  /** The name in the sidebar and on the start page, and the line under it. */
  brand: string;
  tagline: string;
  /** The picture behind the portal (Settings → Theme). */
  wallpaper: Wallpaper;
  /** How the window is laid out and how things move in it (Settings → Theme → Layout). */
  layout: Layout;
}

export const FONTS = {
  inter: { name: "Inter", css: 'Inter, "Segoe UI", system-ui, sans-serif' },
  system: { name: "System", css: 'system-ui, "Segoe UI", sans-serif' },
  mono: { name: "Monospace", css: '"JetBrains Mono", "Cascadia Code", Consolas, ui-monospace, monospace' },
  serif: { name: "Serif", css: 'Georgia, "Iowan Old Style", "Times New Roman", serif' },
  rounded: { name: "Rounded", css: '"Nunito", "Segoe UI Variable Display", "Trebuchet MS", system-ui, sans-serif' },
} as const;
export type FontKey = keyof typeof FONTS;

export const COLOR_LABELS: Record<keyof ThemeColors, string> = {
  bg: "Background",
  sidebar: "Sidebar",
  panel: "Panels",
  field: "Fields",
  ink: "Text",
  muted: "Quiet text",
  line: "Lines",
  accent: "Accent",
  accentInk: "Text on accent",
  ok: "Good",
  warn: "Warning",
};
