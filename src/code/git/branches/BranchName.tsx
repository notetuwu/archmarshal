// The branch picker asking a name: for a new branch (from the current one, or from what was picked), or a new name
// for the branch you're on.
import { useTranslation } from "react-i18next";
import { GitBranchPlus, Pencil } from "lucide-react";
import { Pop, type Place } from "../../git-menu";

export function BranchName({
  at,
  onClose,
  title,
  mode,
  name,
  setName,
  fromLabel,
  current,
  make,
}: {
  at: Place;
  onClose: () => void;
  title: string;
  mode: "name" | "rename";
  name: string;
  setName: (name: string) => void;
  /** What a new branch starts from, in words. */
  fromLabel: string;
  /** The branch you're on (a new name must differ). */
  current: string;
  make: () => Promise<void>;
}) {
  const { t } = useTranslation("codeTools");
  return (
    <Pop at={at} onClose={onClose} label={title} className="gt-branches">
      <div className="menu-head">
        <span>{title}</span>
        {mode === "name" && <small>{t("branches.from", { ref: fromLabel })}</small>}
      </div>
      <input
        className="menu-find"
        autoFocus
        value={name}
        spellCheck={false}
        placeholder={mode === "rename" ? t("branches.newNamePlaceholder") : t("branches.namePlaceholder")}
        aria-label={mode === "rename" ? t("branches.newNameAria") : t("branches.nameAria")}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void make();
          }
        }}
      />
      <button
        type="button"
        className="menu-item foot"
        disabled={!name.trim() || (mode === "rename" && name.trim() === current)}
        onClick={make}
      >
        {mode === "rename" ? <Pencil /> : <GitBranchPlus />}
        <span className="grow">{mode === "rename" ? t("common:actions.rename") : t("branches.createButton")}</span>
        <span className="cap">Enter</span>
      </button>
    </Pop>
  );
}
