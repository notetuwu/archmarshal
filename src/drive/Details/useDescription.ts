// A thing's description in the sidebar (Details.tsx): read when the sidebar comes up on it (nothing kept between two
// things), edited in a quiet field and saved when it's left or Enter is pressed (server/drive/notes.ts).
import { useEffect, useState } from "react";
import { noteGet, notePut } from "../api";

export type Description = ReturnType<typeof useDescription>;

export function useDescription(drive: string, rel: string, toast: (text: string, warn?: boolean) => void) {
  const [note, setNote] = useState<{ text: string; updated: number } | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  useEffect(() => {
    setEditing(false);
    setDraft("");
    setNote(null);
    let live = true;
    noteGet(drive, rel).then(
      (r) => {
        if (live) setNote(r);
      },
      () => {
        if (live) setNote({ text: "", updated: 0 });
      },
    );
    return () => {
      live = false;
    };
  }, [drive, rel]);

  const saveDesc = () => {
    const text = draft.trim();
    if (text === (note?.text || "")) {
      setEditing(false);
      return;
    }
    notePut(drive, rel, text).then(
      (r) => {
        setNote({ text, updated: r.updated });
        setEditing(false);
      },
      (e) => toast((e as Error).message, true),
    );
  };
  return { note, editing, setEditing, draft, setDraft, saveDesc };
}
