// A menu over everything on the page, an open dialog too: in the browser's top layer, where the kit's look and place
// still hold (menu.css).
import { useLayoutEffect, type RefObject } from "react";

export function useTopLayer(el: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const m = el.current;
    if (!m?.showPopover) return;
    m.popover = "manual";
    m.showPopover();
  }, [el]);
}
