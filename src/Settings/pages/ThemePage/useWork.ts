// What the theme page's picture parts share: whether one is being saved, and the note of what went wrong (it goes
// away by itself after a while).
import { useRef, useState } from "react";

export function useWork() {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const noteTimer = useRef(0);
  const complain = (e: unknown) => {
    setNote((e as Error).message);
    clearTimeout(noteTimer.current);
    noteTimer.current = window.setTimeout(() => setNote(""), 9000);
  };
  return { busy, setBusy, note, setNote, complain };
}
export type Work = ReturnType<typeof useWork>;
