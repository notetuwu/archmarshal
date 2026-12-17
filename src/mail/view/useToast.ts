// Mail's toast at the bottom: a few words for nine seconds, with Undo after a move.
import { useRef, useState } from "react";

export interface Note {
  text: string;
  undo?: { account: string; id: string; action: string };
}

export function useToast() {
  const [note, setNote] = useState<Note | null>(null);
  const noteTimer = useRef(0);
  const say = (text: string, undo?: { account: string; id: string; action: string }) => {
    setNote({ text, undo });
    clearTimeout(noteTimer.current);
    noteTimer.current = window.setTimeout(() => setNote(null), 9000);
  };
  return { note, setNote, say };
}
