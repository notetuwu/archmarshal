// The theme's type and shape: the font, the text size, the corners and the spacing.
import { useTranslation } from "react-i18next";
import { FONTS, type FontKey, type Theme } from "../../../../shared/theme";
import { formatNumber } from "../../../i18n/format";
import type { SetTheme } from "./Colours";
import { DENSITY_KEYS, FONT_KEYS, named } from "./keys";

export function TypeShape({ theme, set }: { theme: Theme; set: SetTheme }) {
  const { t } = useTranslation("settings");
  return (
    <>
      <h2>{t("theme.typeShape")}</h2>
      <div className="box">
        <div className="grid2">
          <label className="field">
            {t("theme.fontLabel")}
            <select value={theme.font} onChange={(e) => set({ font: e.target.value as FontKey })}>
              {(Object.keys(FONTS) as FontKey[]).map((f) => (
                <option key={f} value={f}>
                  {named(t, FONT_KEYS, f, FONTS[f].name)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            {t("theme.textSize")}
            <div className="range">
              <input
                type="range"
                min={12}
                max={18}
                step={1}
                value={theme.fontSize}
                onChange={(e) => set({ fontSize: Number(e.target.value) })}
              />
              <output>{t("theme.px", { n: formatNumber(theme.fontSize) })}</output>
            </div>
          </label>
          <label className="field">
            {t("theme.corners")}
            <div className="range">
              <input
                type="range"
                min={0}
                max={20}
                step={1}
                value={theme.radius}
                onChange={(e) => set({ radius: Number(e.target.value) })}
              />
              <output>{t("theme.px", { n: formatNumber(theme.radius) })}</output>
            </div>
          </label>
          <div className="field">
            {t("theme.spacing")}
            <div className="seg" style={{ justifySelf: "start" }}>
              {(["compact", "cozy", "roomy"] as const).map((d) => (
                <button key={d} className={theme.density === d ? "on" : ""} onClick={() => set({ density: d })}>
                  {t(DENSITY_KEYS[d])}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
