// The guest page's look: the owner's theme put on the page, and their background picture behind it.
import { themeVars, WALL_POS_CSS, type Theme } from "../../shared/theme";

export function applyTheme(t: Theme) {
  const vars = themeVars(t),
    root = document.documentElement;
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  root.dataset.scheme = t.scheme;
  root.style.background = vars["--bg-solid"];
}

/** The owner's background picture, as Archmarshal shows it. */
export function Wall({ theme }: { theme: Theme | null }) {
  if (!theme) return null;
  const wp = theme.wallpaper,
    url = (theme.scheme === "dark" ? wp.dark : wp.light) || "";
  if (!url) return null;
  return (
    <div
      className="wall"
      aria-hidden="true"
      style={{
        backgroundImage: `url("${url}")`,
        backgroundSize: wp.fit === "tile" ? "auto" : wp.fit,
        backgroundRepeat: wp.fit === "tile" ? "repeat" : "no-repeat",
        backgroundPosition: WALL_POS_CSS[wp.pos],
        ...(wp.blur ? { filter: `blur(${wp.blur}px)`, inset: "-40px" } : {}),
      }}
    />
  );
}
