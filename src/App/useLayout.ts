// The left bar's width: folded to its icons by choice (remembered), or by itself in a small window.
import { useEffect, useState } from "react";

export function useLayout() {
  const [narrow, setNarrow] = useState(() => localStorage.getItem("portal-side") === "narrow");
  // (A small window folds the left bar to its icons by itself, unless it was opened wide in this window on purpose.)
  const [small, setSmall] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(max-width: 1100px)").matches,
  );
  const [wideAnyway, setWideAnyway] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(max-width: 1100px)"),
      on = () => {
        setSmall(m.matches);
        if (!m.matches) setWideAnyway(false);
      };
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  const folded = narrow || (small && !wideAnyway);
  /** It's on its way (its width glides then, and only then). */
  const [folding, setFolding] = useState(0);
  useEffect(() => {
    if (!folding) return;
    const timer = setTimeout(() => setFolding(0), 260);
    return () => clearTimeout(timer);
  }, [folding]);
  const toggleNarrow = () => {
    setFolding((n) => n + 1);
    if (small && !narrow) return setWideAnyway((w) => !w);
    setNarrow((n) => {
      localStorage.setItem("portal-side", n ? "wide" : "narrow");
      return !n;
    });
  };
  return { folded, folding: folding > 0, toggleNarrow };
}
