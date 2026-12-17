// A theme as CSS variables, for the portal and for the apps' pages it embeds.
import { DEFAULT_WALLPAPER, FONTS, type Theme } from "./types";
const mix = (a: string, b: string, pct: number) => `color-mix(in srgb, ${a}, ${b} ${pct}%)`;

/** The portal's own CSS variables (the names are the trip planner's, plus a few). With `portal`, and a picture set for
 *  the scheme in use, the four surfaces (--bg, --sidebar, --panel, --field) are mixed with transparency by the
 *  wallpaper's strength, so the picture (a fixed layer behind everything, in the page) shows through; the same
 *  colours stay whole as `--bg-solid` &c, for what must be opaque (the terminal, the page behind the picture). An app's
 *  page gets the same (appThemeCss below): its frame is see-through, so it looks part of the portal. */
export function themeVars(t: Theme, portal = true): Record<string, string> {
  const c = t.colors,
    dark = t.scheme === "dark";
  const wp = t.wallpaper || DEFAULT_WALLPAPER;
  const wall = portal ? (t.scheme === "dark" ? wp.dark : wp.light) || "" : "";
  // The picture shows by the strength: 0 leaves the surface whole, 100 opens it most of the way.
  const see = (base: string, k: number) =>
    wall ? `color-mix(in srgb, ${base} ${Math.max(10, Math.round(100 - wp.strength * k))}%, transparent)` : base;
  return {
    "--bg": see(c.bg, 0.85),
    "--sidebar": see(c.sidebar, 0.75),
    "--panel": see(c.panel, 0.5),
    "--field": see(c.field, 0.5),
    "--bg-solid": c.bg,
    "--sidebar-solid": c.sidebar,
    "--panel-solid": c.panel,
    "--field-solid": c.field,
    "--ink": c.ink,
    "--muted": c.muted,
    "--line": c.line,
    "--line-strong": mix(c.line, c.ink, 16),
    "--hover": mix(c.panel, c.ink, 7),
    "--accent": c.accent,
    "--accent-ink": c.accentInk,
    "--accent-soft": mix(c.panel, c.accent, 20),
    "--ok": c.ok,
    "--ok-soft": mix(c.panel, c.ok, 18),
    "--warn": c.warn,
    // With a picture behind the portal a window's surface is see-through, so what lies behind it is blurred (at least
    // 12px, more if the picture's own blur is set higher): the page's text then can't be read through the window's.
    "--glass": wall ? `blur(${Math.max(12, wp.blur)}px)` : "none",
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

/** The same look as a stylesheet for an app's page shown inside the portal: the variables of shared/protocol/
 *  (THEME_VARS) set on :root, strongly enough to win over an app's own light and dark themes, and the font. An app
 *  that styles itself with these names follows the portal's theme without doing anything else. */
export function appThemeCss(t: Theme): string {
  // The portal's own surfaces, see-through over a picture as its are, and its glass: an app's frame has no background,
  // so the picture behind the portal shows through the app's page too, and its menus and windows blur it.
  const v = themeVars(t, true);
  const names = [
    "--bg",
    "--sidebar",
    "--panel",
    "--field",
    "--bg-solid",
    "--sidebar-solid",
    "--panel-solid",
    "--field-solid",
    "--glass",
    "--ink",
    "--muted",
    "--line",
    "--line-strong",
    "--hover",
    "--accent",
    "--accent-ink",
    "--accent-soft",
    "--ok",
    "--ok-soft",
    "--warn",
    "--focus",
    "--shadow",
    "--shadow-pop",
    "--radius",
    "--radius-lg",
    "--radius-box",
    "--control-h",
    "--pad",
    "--font",
    "--font-size",
  ];
  const chevron = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='${encodeURIComponent(t.colors.muted)}' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E")`;
  return (
    `html:root, html:root[data-theme] { ${names.map((n) => `${n}: ${v[n]};`).join(" ")} --chevron: ${chevron}; color-scheme: ${t.scheme}; }\n` +
    // (Nothing solid under the page's own see-through background, so the picture shows behind it.)
    `html { background: transparent; } html body { background: var(--bg); }\n` +
    `html body { font-family: ${v["--font"]}; font-size: ${v["--font-size"]}; }\n` +
    `html button.primary, html .btn { font-family: ${v["--font"]}; }\n`
  );
}
