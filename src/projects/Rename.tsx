// A chat's title that can be changed where it's shown (a tab, the project's head): a double click makes it a field;
// Enter or leaving it keeps the new title, Escape goes back.
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

export function RenameField({ title, onDone }: { title: string; onDone: (title: string | null) => void }) {
  const { t } = useTranslation("projects");
  const [text, setText] = useState(title);
  const field = useRef<HTMLInputElement>(null);
  const over = useRef(false);
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  const end = (keep: boolean) => {
    if (over.current) return;
    over.current = true;
    const t = text.replace(/\s+/g, " ").trim().slice(0, 80);
    onDone(keep && t && t !== title ? t : null);
  };
  return (
    <input
      ref={field}
      className="pj-rename"
      value={text}
      maxLength={80}
      aria-label={t("rename.aria")}
      spellCheck={false}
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
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      draggable={false}
      onDragStart={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    />
  );
}
