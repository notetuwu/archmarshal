// The field an item of a loop's checklist is reworded in.
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

/** An item's words being changed (the chat's RenameField, for a longer text): Enter or leaving keeps them, Escape not. */
export function Reword({ text: was, onDone }: { text: string; onDone: (text: string | null) => void }) {
  const { t: tr } = useTranslation("projects");
  const [text, setText] = useState(was);
  const field = useRef<HTMLInputElement>(null),
    over = useRef(false);
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  const end = (keep: boolean) => {
    if (over.current) return;
    over.current = true;
    const t = text.replace(/\s+/g, " ").trim().slice(0, 300);
    onDone(keep && t && t !== was ? t : null);
  };
  return (
    <input
      ref={field}
      className="pj-rename loop-field"
      value={text}
      maxLength={300}
      aria-label={tr("loopPanel.item.textAria")}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => end(true)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") {
          e.preventDefault();
          end(true);
        } else if (e.key === "Escape") {
          e.preventDefault();
          end(false);
        }
      }}
    />
  );
}
