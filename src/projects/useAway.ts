// A hook for something that floats (a menu, a pop-up): it closes on a click anywhere else, or Escape. Used by the
// project's page, the Overview's sort menu and the tests' pop-up.
import { useEffect, useRef } from "react";

/** Closes something that floats on a click anywhere else, or Escape. */
export function useAway(open: boolean, close: () => void) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (!el.current?.contains(e.target as Node)) close();
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", esc, true);
    };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return el;
}
