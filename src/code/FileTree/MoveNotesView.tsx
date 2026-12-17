// What a move or a copy shows over everything: the question when a name is taken, and the toast with Undo.
import type { RefObject } from "react";
import { createPortal } from "react-dom";
import { DoneToast } from "./DoneToast";
import { TakenDialog } from "./TakenDialog";
import type { MoveNotes } from "./useMoveNotes";

export function MoveNotesView({ notes, box }: { notes: MoveNotes; box: RefObject<HTMLDivElement | null> }) {
  const { ask, setAsk, done, setDone, takeBack } = notes;
  return (
    <>
      {ask &&
        createPortal(
          <TakenDialog
            title={ask.title}
            text={ask.text}
            noReplace={ask.noReplace}
            onAnswer={(a) => {
              setAsk(null);
              ask.answer(a);
              box.current?.focus();
            }}
          />,
          document.body,
        )}
      {done &&
        createPortal(
          <DoneToast
            key={done.n}
            text={done.text}
            busy={done.busy}
            onUndo={done.undo ? takeBack : undefined}
            onClose={() => setDone(null)}
          />,
          document.body,
        )}
    </>
  );
}
