// The look of the portal, and how it's handed to the apps it embeds.
// types.ts: a theme's shape; presets.ts: the ready-made ones; layout.ts: how the window is laid out; clean.ts: making one whole; css.ts: one as CSS.
export { COLOR_LABELS, DEFAULT_WALLPAPER, FONTS, WALL_POS_CSS } from "./types";
export type { FontKey, Theme, ThemeColors, Wallpaper, WallPos } from "./types";
export { DEFAULT_THEME, PRESETS } from "./presets";
export { cleanLayout, DEFAULT_LAYOUT } from "./layout";
export type { Layout, ProjectShows } from "./layout";
export { cleanTheme } from "./clean";
export { appThemeCss, themeVars } from "./css";
