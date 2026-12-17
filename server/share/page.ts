// What the guest's page wears: the owner's theme, handed over by the owner's side (api.ts's wireShareMail), as the share
// server never reads Archmarshal's settings itself. And what's shown when there's no built page (dist/guest.html).
import type { Theme } from "../../shared/theme";

let themeOf: () => Theme | null = () => null;
export const setThemeSource = (fn: () => Theme | null) => {
  themeOf = fn;
};
/** The theme as anyone may see it: its colours and font. The name and line the owner gave their Archmarshal stay here,
 *  and the background picture (it can be a photo of theirs) is only for someone signed in. */
export function guestTheme(signedIn: boolean): Theme | null {
  let t: Theme | null = null;
  try {
    t = themeOf();
  } catch {
    /* no theme */
  }
  if (!t) return null;
  return {
    ...t,
    brand: "",
    tagline: "",
    wallpaper: t.wallpaper && (signedIn ? t.wallpaper : { ...t.wallpaper, dark: "", light: "" }),
  };
}

export const NO_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Archmarshal</title></head>
<body><p>This page isn't available right now. Try again later.</p></body></html>`;
