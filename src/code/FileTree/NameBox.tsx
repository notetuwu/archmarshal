// The field a new or renamed row's name is typed into: Enter or leaving it says the name, Escape lets it be.
import { useTranslation } from "react-i18next";

export function NameBox({ was, done, cancel }: { was: string; done: (name: string) => void; cancel: () => void }) {
  const { t } = useTranslation("code");
  return (
    <input
      className="cs-name"
      autoFocus
      defaultValue={was}
      spellCheck={false}
      aria-label={t("fileTree.nameAria")}
      onFocus={(e) => {
        const dot = was.lastIndexOf(".");
        e.currentTarget.setSelectionRange(0, dot > 0 ? dot : was.length);
      }}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onBlur={(e) => done(e.currentTarget.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          e.currentTarget.value = "";
          cancel();
        }
      }}
    />
  );
}
