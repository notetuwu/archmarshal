// The sidebar's description (Details.tsx, kept by useDescription.ts): the owner's quiet field, or — for a guest —
// the owner's text, read only, when there is one.
import { Pencil } from "lucide-react";
import { useTranslation } from "react-i18next";
import { GUEST } from "../guest";
import type { Description } from "./useDescription";

export function DescriptionSection({ desc }: { desc: Description }) {
  const { t } = useTranslation("drive");
  const { note, editing, setEditing, draft, setDraft, saveDesc } = desc;
  return GUEST ? (
    note?.text ? (
      <section className="dv-info-sec">
        <p className="dv-desc-read">{note.text}</p>
      </section>
    ) : null
  ) : (
    <section className="dv-info-sec">
      {editing ? (
        <textarea
          className="dv-desc-field"
          value={draft}
          maxLength={2000}
          autoFocus
          spellCheck={false}
          rows={3}
          placeholder={t("info.descriptionPlaceholder")}
          aria-label={t("info.description")}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={saveDesc}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              saveDesc();
            }
            if (e.key === "Escape") {
              e.stopPropagation();
              setDraft(note?.text || "");
              setEditing(false);
            }
          }}
        />
      ) : (
        <button
          type="button"
          className={`dv-desc${note?.text ? "" : " empty"}`}
          title={note?.text ? t("info.editDescriptionTip") : undefined}
          onClick={() => {
            setDraft(note?.text || "");
            setEditing(true);
          }}
        >
          {note?.text || t("info.addDescription")}
          <Pencil />
        </button>
      )}
    </section>
  );
}
