// The look of the portal, and how it's handed to the apps it embeds.

export interface ThemeColors {
  bg: string; sidebar: string; panel: string; field: string;
  ink: string; muted: string; line: string;
  accent: string; accentInk: string; ok: string; warn: string;
}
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
  bg: "Background", sidebar: "Sidebar", panel: "Panels", field: "Fields",
  ink: "Text", muted: "Quiet text", line: "Lines",
  accent: "Accent", accentInk: "Text on accent", ok: "Good", warn: "Warning",
};

const base = { font: "inter" as FontKey, fontSize: 14, radius: 8, density: "cozy" as const, brand: "Archmarshal", tagline: "Your apps, under one command." };

/** The first two are the trip planner's own dark and light colours. */
export const PRESETS: Record<string, { name: string; theme: Omit<Theme, "brand" | "tagline" | "preset"> }> = {
  "planner-dark": { name: "Planner dark", theme: { ...base, scheme: "dark", colors: { bg: "#121212", sidebar: "#0c0c0d", panel: "#1b1b1c", field: "#232325", ink: "#ececea", muted: "#a09d98", line: "#2e2e30", accent: "#ff5c74", accentInk: "#1b0a0d", ok: "#6cc890", warn: "#e6a640" } } },
  "planner-light": { name: "Planner light", theme: { ...base, scheme: "light", colors: { bg: "#f4f4f2", sidebar: "#ebeae6", panel: "#ffffff", field: "#fafaf9", ink: "#1c1b1a", muted: "#6b6864", line: "#e3e1dd", accent: "#c8102e", accentInk: "#ffffff", ok: "#217a49", warn: "#b26a00" } } },
  voyage: { name: "Voyage", theme: { ...base, font: "mono", fontSize: 13, radius: 10, scheme: "dark", colors: { bg: "#262b36", sidebar: "#0d0d0f", panel: "#1c2029", field: "#11141a", ink: "#d7e3f4", muted: "#7d8ba1", line: "#353c4a", accent: "#f07c8a", accentInk: "#1d0b0e", ok: "#63d08a", warn: "#e8b45a" } } },
  fjord: { name: "Fjord", theme: { ...base, radius: 6, scheme: "dark", colors: { bg: "#2e3440", sidebar: "#272c36", panel: "#3b4252", field: "#343b49", ink: "#eceff4", muted: "#a3adbf", line: "#4c566a", accent: "#88c0d0", accentInk: "#1f2a30", ok: "#a3be8c", warn: "#ebcb8b" } } },
  terminal: { name: "Terminal", theme: { ...base, font: "mono", fontSize: 13, radius: 2, density: "compact", scheme: "dark", colors: { bg: "#050805", sidebar: "#020402", panel: "#0b120b", field: "#0f190f", ink: "#b8f5b0", muted: "#5f9a5a", line: "#1c331b", accent: "#39ff6a", accentInk: "#021005", ok: "#39ff6a", warn: "#ffd75e" } } },
  paper: { name: "Paper", theme: { ...base, font: "serif", fontSize: 15, radius: 4, density: "roomy", scheme: "light", colors: { bg: "#f6f1e7", sidebar: "#ece5d6", panel: "#fffdf8", field: "#fbf7ee", ink: "#2b2620", muted: "#7a7064", line: "#ddd3c0", accent: "#8a4b2a", accentInk: "#fff8ee", ok: "#4f7a3a", warn: "#a86a12" } } },
  dusk: { name: "Dusk", theme: { ...base, font: "rounded", radius: 14, scheme: "dark", colors: { bg: "#1a1625", sidebar: "#130f1c", panel: "#231d33", field: "#2b2440", ink: "#ece6ff", muted: "#a99fc4", line: "#3a3154", accent: "#b794ff", accentInk: "#170f2b", ok: "#7fd6a8", warn: "#f0b86a" } } },
};

export const DEFAULT_THEME: Theme = { ...PRESETS["planner-dark"].theme, preset: "planner-dark", brand: base.brand, tagline: base.tagline };

const HEX = /^#[0-9a-f]{6}$/i;
/** A theme with anything missing or odd replaced by the default's. */
export function cleanTheme(t: Partial<Theme> | undefined): Theme {
  const d = DEFAULT_THEME, c: Partial<ThemeColors> = t?.colors && typeof t.colors === "object" ? t.colors : {};
  const colors = Object.fromEntries((Object.keys(d.colors) as (keyof ThemeColors)[]).map((k) => [k, typeof c[k] === "string" && HEX.test(c[k]!) ? c[k]! : d.colors[k]])) as unknown as ThemeColors;
  const num = (v: unknown, lo: number, hi: number, fallback: number) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Math.min(hi, Math.max(lo, Number(v))) : fallback);
  return {
    preset: typeof t?.preset === "string" && (t.preset === "" || t.preset in PRESETS) ? t.preset : t?.colors ? "" : d.preset,
    scheme: t?.scheme === "light" ? "light" : t?.scheme === "dark" ? "dark" : d.scheme,
    colors,
    font: t?.font && t.font in FONTS ? t.font : d.font,
    fontSize: num(t?.fontSize, 12, 18, d.fontSize),
    radius: num(t?.radius, 0, 20, d.radius),
    density: t?.density === "compact" || t?.density === "roomy" || t?.density === "cozy" ? t.density : d.density,
    brand: typeof t?.brand === "string" && t.brand.trim() ? t.brand.trim().slice(0, 30) : d.brand,
    tagline: typeof t?.tagline === "string" ? t.tagline.slice(0, 80) : d.tagline,
  };
}

const mix = (a: string, b: string, pct: number) => `color-mix(in srgb, ${a}, ${b} ${pct}%)`;

/** The portal's own CSS variables (the names are the trip planner's, plus a few). */
export function themeVars(t: Theme): Record<string, string> {
  const c = t.colors, dark = t.scheme === "dark";
  return {
    "--bg": c.bg, "--sidebar": c.sidebar, "--panel": c.panel, "--field": c.field,
    "--ink": c.ink, "--muted": c.muted, "--line": c.line,
    "--line-strong": mix(c.line, c.ink, 16),
    "--hover": mix(c.panel, c.ink, 7),
    "--accent": c.accent, "--accent-ink": c.accentInk,
    "--accent-soft": mix(c.panel, c.accent, 20),
    "--ok": c.ok, "--ok-soft": mix(c.panel, c.ok, 18), "--warn": c.warn,
    "--focus": mix("transparent", c.accent, 32),
    "--shadow": dark ? "none" : "0 1px 2px rgba(20,18,15,.04), 0 2px 10px rgba(20,18,15,.04)",
    "--shadow-pop": dark ? "0 10px 32px rgba(0,0,0,.5)" : "0 8px 28px rgba(20,18,15,.16)",
    "--radius": `${t.radius}px`,
    "--radius-lg": `${Math.round(t.radius * 1.5)}px`,
    "--radius-box": `${Math.min(22, Math.round(t.radius * 2.25))}px`,
    "--font": FONTS[t.font].css,
    "--font-size": `${t.fontSize}px`,
    "--pad": t.density === "compact" ? "0.8" : t.density === "roomy" ? "1.25" : "1",
    "--control-h": t.density === "compact" ? "32px" : t.density === "roomy" ? "40px" : "36px",
    "color-scheme": t.scheme,
  };
}

/** The same look as a stylesheet for an app's page shown inside the portal: the variables of shared/protocol.ts
 *  (THEME_VARS) set on :root, strongly enough to win over an app's own light and dark themes, and the font. An app
 *  that styles itself with these names follows the portal's theme without doing anything else. */
export function appThemeCss(t: Theme): string {
  const v = themeVars(t);
  const names = ["--bg", "--sidebar", "--panel", "--field", "--ink", "--muted", "--line", "--line-strong", "--hover", "--accent", "--accent-ink", "--accent-soft", "--ok", "--ok-soft", "--warn", "--focus", "--shadow", "--shadow-pop", "--radius", "--radius-lg", "--radius-box", "--control-h", "--pad", "--font", "--font-size"];
  const chevron = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='${encodeURIComponent(t.colors.muted)}' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E")`;
  return `html:root, html:root[data-theme] { ${names.map((n) => `${n}: ${v[n]};`).join(" ")} --chevron: ${chevron}; color-scheme: ${t.scheme}; }\n`
    + `html body { font-family: ${v["--font"]}; font-size: ${v["--font-size"]}; }\n`
    + `html button.primary, html .btn { font-family: ${v["--font"]}; }\n`;
}
