// The picture behind the portal (Settings → Theme), the one for the scheme in use.
import { WALL_POS_CSS, type Theme } from "../../shared/theme";

export function Wall({ theme }: { theme: Theme }) {
  const wp = theme.wallpaper,
    wallUrl = (theme.scheme === "dark" ? wp.dark : wp.light) || "";
  if (!wallUrl) return null;
  return (
    <div
      className="wall"
      aria-hidden="true"
      style={{
        backgroundImage: `url("${wallUrl}")`,
        backgroundSize: wp.fit === "tile" ? "auto" : wp.fit,
        backgroundRepeat: wp.fit === "tile" ? "repeat" : "no-repeat",
        backgroundPosition: WALL_POS_CSS[wp.pos],
        ...(wp.blur ? { filter: `blur(${wp.blur}px)`, inset: "-40px" } : {}),
      }}
    />
  );
}
