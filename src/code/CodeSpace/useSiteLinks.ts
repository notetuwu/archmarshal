// While a code view is in sight, a link to a dev server on this computer (in a chat, in the terminal) opens in a browser
// tab among its files (../sites.ts).
import { useEffect, useRef } from "react";
import { giveSites } from "../sites";
import type { WithCtx } from "./stages";

export function useSiteLinks(c: WithCtx) {
  const now = useRef(c);
  now.current = c;
  useEffect(
    () =>
      giveSites({
        el: () => (now.current.folder ? now.current.rootEl.current : null),
        open: (url) => now.current.openSite(url),
      }),
    [],
  );
}
