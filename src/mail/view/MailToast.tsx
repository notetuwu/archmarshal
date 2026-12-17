// Mail's toast at the bottom: what was just done, with Undo after a move.
import { Undo2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Note } from "./useToast";

interface Props {
  note: Note;
  setNote: (note: null) => void;
  move: (th: { account: string; id: string }, action: string, undoing?: boolean) => void;
}

export function MailToast({ note, setNote, move }: Props) {
  const { t } = useTranslation("mail");
  return (
    <div className="mail-toast">
      {note.text}
      {note.undo && (
        <button
          className="link-btn"
          onClick={() => {
            const u = note.undo!;
            setNote(null);
            move(u, u.action, true);
          }}
        >
          <Undo2 /> {t("common:actions.undo")}
        </button>
      )}
      <button className="icon-btn" aria-label={t("common:actions.close")} onClick={() => setNote(null)}>
        <X />
      </button>
    </div>
  );
}
