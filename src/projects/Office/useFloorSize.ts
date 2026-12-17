// How big the office's floor is: the side bar's width, and the height the rooms may take.
import { useLayoutEffect, useState, type RefObject } from "react";

/** The rooms are laid out for the width the side bar has now, with desks as big as its height allows. */
export function useFloorSize(floor: RefObject<HTMLDivElement | null>) {
  const [px, setPx] = useState(0),
    [high, setHigh] = useState(0);
  useLayoutEffect(() => {
    const el = floor.current;
    if (!el) return;
    const read = () => {
      const w = el.clientWidth;
      if (w) {
        setPx(w);
        setHigh(el.parentElement!.clientHeight - 16);
      }
    };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el.parentElement!);
    return () => watch.disconnect();
  }, []);
  return { px, high };
}
