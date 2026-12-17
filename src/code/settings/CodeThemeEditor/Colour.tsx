// A colour field of the code theme editor: a swatch for the browser's picker and a field for "#aabbcc(80)".
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { hex } from "../../ext/codeTheme/own";

/** A colour to pick: the swatch opens the browser's own picker, the field takes "#aabbcc" (and how see-through it is,
 *  "#aabbcc80", which the picker keeps). */
export function Colour({ value, label, onChange }: { value: string; label: string; onChange: (c: string) => void }) {
  const { t } = useTranslation("codeTools");
  const full = hex(value) || "#000000";
  const [typed, setTyped] = useState<string | null>(null);
  useEffect(() => {
    setTyped(null);
  }, [value]);
  return (
    <span className="cte-colour">
      <input
        type="color"
        aria-label={t("themeEditor.colourAria", { label })}
        title={t("themeEditor.pickColourTip")}
        value={full.slice(0, 7).toLowerCase()}
        onChange={(e) => onChange((e.target.value + full.slice(7)).toUpperCase())}
      />
      <input
        type="text"
        className="cte-hex"
        aria-label={t("themeEditor.hexAria", { label })}
        spellCheck={false}
        maxLength={9}
        value={typed ?? full}
        onChange={(e) => {
          const v = e.target.value.trim();
          setTyped(v);
          const c = hex(v.startsWith("#") ? v : `#${v}`);
          if (c) onChange(c);
        }}
        onBlur={() => setTyped(null)}
      />
    </span>
  );
}
