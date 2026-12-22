// The picture behind the portal (Settings → Theme), the one for the scheme in use.
import { WALL_POS_CSS, type Theme } from "../../shared/theme";

/** How far a picture frosted all the way is blurred, in pixels, and how much darker it gets. */
const FROST = 90,
  DARKER = 0.3;

const wallOf = (theme: Theme) => (theme.scheme === "dark" ? theme.wallpaper.dark : theme.wallpaper.light) || "";
/** Whether there's a picture behind the page (the frame's class `walled`). */
export const hasWall = (theme: Theme) => !!wallOf(theme);

export function Wall({ theme }: { theme: Theme }) {
  const wp = theme.wallpaper,
    wallUrl = wallOf(theme);
  if (!wallUrl) return null;
  // (Frosted: the picture is a soft glow of its colours behind the page, a little darker so text stays easy to read.)
  const frost = theme.layout.frost / 100,
    blur = Math.max(Math.round(FROST * frost), wp.blur);
  return (
    <div
      className="wall"
      aria-hidden="true"
      style={{
        backgroundImage: `url("${wallUrl}")`,
        backgroundSize: wp.fit === "tile" ? "auto" : wp.fit,
        backgroundRepeat: wp.fit === "tile" ? "repeat" : "no-repeat",
        backgroundPosition: WALL_POS_CSS[wp.pos],
        ...(blur
          ? {
              filter: `blur(${blur}px)${frost && theme.scheme === "dark" ? ` brightness(${1 - DARKER * frost})` : ""}`,
              inset: `${-Math.max(40, blur * 2)}px`,
            }
          : {}),
      }}
    />
  );
}
