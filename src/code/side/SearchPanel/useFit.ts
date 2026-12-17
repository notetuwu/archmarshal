// How many characters of code a match's row of the Search tab has room for (the side bar can be narrow, and is
// resized): measured on a row's text, again whenever the list changes size.
import { useEffect, useRef, useState, type RefObject } from "react";

export function useFit(listEl: RefObject<HTMLDivElement | null>, hasList: boolean, to: string) {
  const now = useRef({ to });
  now.current = { to };
  const [fit, setFit] = useState(40);
  useEffect(() => {
    const el = listEl.current;
    if (!el) return;
    const measure = () => {
      const probe = el.querySelector<HTMLElement>(".srch-text");
      if (!probe) return;
      const ruler = document.createElement("span");
      ruler.className = "srch-text";
      ruler.style.cssText = "position:absolute;visibility:hidden;flex:none";
      ruler.textContent = "0".repeat(40);
      probe.parentElement!.appendChild(ruler);
      const ch = ruler.getBoundingClientRect().width / 40 || 7;
      ruler.remove();
      // (The row's own end: the replace button, when there's something to replace with.)
      const room =
        el.getBoundingClientRect().left +
        el.clientWidth -
        probe.getBoundingClientRect().left -
        (now.current.to ? 30 : 8);
      setFit(Math.max(12, Math.floor(room / ch)));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [hasList, !!to]);
  return fit;
}
