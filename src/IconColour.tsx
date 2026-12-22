// The colour of a project's icon (IconPick.tsx): none, one of a few, or any other.
import { Ban } from "lucide-react";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

const FEW = ["#d64545", "#e2703a", "#d9a021", "#3ba55d", "#2aa198", "#3b82c4", "#7c6cf0", "#b558c9", "#d9578f"];

export function IconColour({ value, onPick }: { value: string; onPick: (color: string) => void }) {
  const { t } = useTranslation("common");
  const wait = useRef(0);
  useEffect(() => () => clearTimeout(wait.current), []);
  const own = !!value && !FEW.includes(value);
  return (
    <div className="icon-colour" role="group" aria-label={t("iconPick.colour")}>
      <button
        type="button"
        className={value ? "" : "on"}
        title={t("iconPick.noColour")}
        aria-label={t("iconPick.noColour")}
        onClick={() => onPick("")}
      >
        <Ban />
      </button>
      {FEW.map((c) => (
        <button
          key={c}
          type="button"
          className={value === c ? "on" : ""}
          aria-label={c}
          style={{ color: c }}
          onClick={() => onPick(c)}
        >
          <i />
        </button>
      ))}
      <label className={own ? "on" : ""} title={t("iconPick.otherColour")}>
        {/* (Dragging through the colours says many a second: the one it rests on is kept.) */}
        <input
          type="color"
          aria-label={t("iconPick.otherColour")}
          key={own ? "own" : "other"}
          defaultValue={value || "#888888"}
          onChange={(e) => {
            const c = e.target.value;
            clearTimeout(wait.current);
            wait.current = window.setTimeout(() => onPick(c), 200);
          }}
        />
      </label>
    </div>
  );
}
