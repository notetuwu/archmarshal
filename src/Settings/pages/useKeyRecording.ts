// Settings → Keyboard shortcuts, recording a command's new keys: the keys pressed are the shortcut until Enter,
// a pause or Escape.
import { useEffect, useRef, useState } from "react";
import { comboOf, keysOf, setKeys, setRecording } from "../../commands";

export function useKeyRecording() {
  /** The command whose keys are being recorded: in place of them (`add`: besides them). */
  const [rec, setRec] = useState<{ id: string; add: boolean } | null>(null);
  const [steps, setSteps] = useState<string[]>([]);
  const done = useRef(0);

  // Recording: the keys pressed are the shortcut (nothing else on the page gets them). Enter keeps what was pressed;
  // a moment without a key after the first keeps it too, unless a second follows; Escape gives up.
  useEffect(() => {
    if (!rec) return;
    setRecording(true);
    let got: string[] = [];
    const keep = () => {
      if (got.length)
        setKeys(
          rec.id,
          rec.add ? [...keysOf(rec.id).filter((k) => k !== got.join(" ")), got.join(" ")] : [got.join(" ")],
        );
      setRec(null);
      setSteps([]);
    };
    const key = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape" && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        setRec(null);
        setSteps([]);
        return;
      }
      if (e.key === "Enter" && !e.ctrlKey && !e.altKey && !e.shiftKey && got.length) return keep();
      const c = comboOf(e);
      if (!c) return;
      got = got.length >= 2 ? [c] : [...got, c];
      setSteps(got);
      clearTimeout(done.current);
      done.current = window.setTimeout(keep, got.length === 2 ? 600 : 1600);
    };
    addEventListener("keydown", key, true);
    return () => {
      removeEventListener("keydown", key, true);
      setRecording(false);
      clearTimeout(done.current);
    };
  }, [rec]);
  return { rec, setRec, steps, setSteps };
}
