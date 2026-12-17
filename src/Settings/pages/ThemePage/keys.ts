// The keys of what the person reads for the theme's parts: colours, checks, presets, fonts, spacing, the picture's fit
// and position.
import type { ThemeColors, WallPos } from "../../../../shared/theme";

/** Keys of what the person reads for the theme's parts (their English names in shared/theme/ and src/palette/ are
 *  the fallback for any not listed). */
export const COLOR_KEYS: Record<keyof ThemeColors, string> = {
  bg: "theme.color.bg",
  sidebar: "theme.color.sidebar",
  panel: "theme.color.panel",
  field: "theme.color.field",
  ink: "theme.color.ink",
  muted: "theme.color.muted",
  line: "theme.color.line",
  accent: "theme.color.accent",
  accentInk: "theme.color.accentInk",
  ok: "theme.color.ok",
  warn: "theme.color.warn",
};
export const CHECK_KEYS: Record<string, string> = {
  "ink/bg": "theme.check.inkBg",
  "ink/panel": "theme.check.inkPanel",
  "muted/bg": "theme.check.mutedBg",
  "accent/bg": "theme.check.accentBg",
  "accentInk/accent": "theme.check.accentInk",
};
export const PRESET_KEYS: Record<string, string> = {
  "planner-dark": "theme.preset.plannerDark",
  "planner-light": "theme.preset.plannerLight",
  voyage: "theme.preset.voyage",
  fjord: "theme.preset.fjord",
  terminal: "theme.preset.terminal",
  paper: "theme.preset.paper",
  dusk: "theme.preset.dusk",
};
export const FONT_KEYS: Record<string, string> = {
  inter: "theme.font.inter",
  system: "theme.font.system",
  mono: "theme.font.mono",
  serif: "theme.font.serif",
  rounded: "theme.font.rounded",
};
export const DENSITY_KEYS = {
  compact: "theme.density.compact",
  cozy: "theme.density.cozy",
  roomy: "theme.density.roomy",
} as const;
export const FIT_KEYS = { cover: "theme.fit.cover", contain: "theme.fit.contain", tile: "theme.fit.tile" } as const;
export const POS_KEYS: Record<WallPos, string> = {
  center: "theme.pos.center",
  top: "theme.pos.top",
  bottom: "theme.pos.bottom",
  left: "theme.pos.left",
  right: "theme.pos.right",
  "top left": "theme.pos.topLeft",
  "top right": "theme.pos.topRight",
  "bottom left": "theme.pos.bottomLeft",
  "bottom right": "theme.pos.bottomRight",
};

/** A name from a table of keys, else the English it came with. */
export const named = (t: (key: string) => string, table: Record<string, string>, id: string, fallback: string) =>
  table[id] ? t(table[id]) : fallback;
