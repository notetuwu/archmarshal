// Whether a tile's strip of tabs is crowded (the tabs squeezed or scrolling), so a button lists them all.
import { useEffect, useState, type RefObject } from "react";

/** `keys` and `names`: the tabs and their titles, joined (looked at again when they change). */
export function useCrowded(tabsEl: RefObject<HTMLDivElement | null>, keys: string, names: string) {
  const [crowded, setCrowded] = useState(false);
  useEffect(() => {
    const el = tabsEl.current;
    if (!el) return;
    // (Tabs give up room before they scroll out of sight: the strip is crowded once they're squeezed, a name cut
    // short in a tab narrower than a tab can be, or once they scroll.)
    const look = () =>
      setCrowded(
        el.scrollWidth > el.clientWidth + 1 ||
          [...el.querySelectorAll<HTMLElement>(".cs-tab")].some((t) => {
            const name = t.querySelector<HTMLElement>(".cs-tab-name"),
              most = parseFloat(getComputedStyle(t).maxWidth) || Infinity;
            return !!name && name.scrollWidth > name.clientWidth + 1 && t.offsetWidth < most - 2;
          }),
      );
    look();
    const watch = new ResizeObserver(look);
    watch.observe(el);
    return () => watch.disconnect();
  }, [keys, names]);
  return crowded;
}
