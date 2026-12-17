// The theme's name and every colour, with how readable the text is on them (and a fix for what isn't).
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { COLOR_LABELS, type Theme, type ThemeColors } from "../../../../shared/theme";
import { formatNumber } from "../../../i18n/format";
import { contrastReport, fixColors } from "../../../palette";
import { CHECK_KEYS, COLOR_KEYS, named } from "./keys";

/** The page's change of the theme: anything changed by hand leaves the preset. */
export type SetTheme = (patch: Partial<Theme>) => void;

export function Colours({ theme, set }: { theme: Theme; set: SetTheme }) {
  const { t } = useTranslation("settings");
  const setColor = (k: keyof ThemeColors, v: string) => {
    if (/^#[0-9a-f]{6}$/i.test(v)) set({ colors: { ...theme.colors, [k]: v.toLowerCase() } });
  };
  const report = useMemo(() => contrastReport(theme.colors), [theme.colors]);
  const failing = report.filter((r) => !r.ok);
  return (
    <>
      <h2>{t("theme.name")}</h2>
      <div className="box">
        <div className="grid2">
          <label className="field">
            {t("theme.appName")}
            <input
              value={theme.brand}
              maxLength={30}
              onChange={(e) => set({ brand: e.target.value, preset: theme.preset })}
            />
          </label>
          <label className="field">
            {t("theme.tagline")}
            <input
              value={theme.tagline}
              maxLength={80}
              onChange={(e) => set({ tagline: e.target.value, preset: theme.preset })}
            />
          </label>
        </div>
      </div>

      <h2>{t("theme.colours")}</h2>
      <div className="box">
        <div className="row">
          <span className="muted">{t("theme.mode")}</span>
          <div className="seg">
            <button className={theme.scheme === "dark" ? "on" : ""} onClick={() => set({ scheme: "dark" })}>
              {t("theme.dark")}
            </button>
            <button className={theme.scheme === "light" ? "on" : ""} onClick={() => set({ scheme: "light" })}>
              {t("theme.light")}
            </button>
          </div>
          <span className="muted" style={{ fontSize: ".86em" }}>
            {t("theme.modeHint")}
          </span>
        </div>
        <div className="colors">
          {(Object.keys(COLOR_LABELS) as (keyof ThemeColors)[]).map((k) => (
            <div className="color" key={k}>
              <input
                type="color"
                value={theme.colors[k]}
                onChange={(e) => setColor(k, e.target.value)}
                aria-label={named(t, COLOR_KEYS, k, COLOR_LABELS[k])}
              />
              <label>
                {named(t, COLOR_KEYS, k, COLOR_LABELS[k])}
                <input
                  type="text"
                  key={theme.colors[k]}
                  defaultValue={theme.colors[k]}
                  maxLength={7}
                  spellCheck={false}
                  onBlur={(e) => setColor(k, e.target.value.trim())}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                  }}
                />
              </label>
            </div>
          ))}
        </div>
      </div>

      <h2>{t("theme.readability")}</h2>
      <div className="box">
        {report.map((r) => (
          <div className="row" key={r.label}>
            <span className="grow">{named(t, CHECK_KEYS, `${r.a}/${r.b}`, r.label)}</span>
            <span className="muted" style={{ fontVariantNumeric: "tabular-nums", fontSize: ".88em" }}>
              {t("theme.ratio", {
                ratio: formatNumber(r.ratio, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
              })}
            </span>
            <span className={`chip ${r.ok ? "ok" : "warn"}`}>
              {r.ok ? t("theme.good") : t("theme.needs", { need: formatNumber(r.need) })}
            </span>
          </div>
        ))}
        {failing.length > 0 && (
          <div className="row">
            <button className="btn small" onClick={() => set({ colors: fixColors(theme.colors, theme.scheme) })}>
              {t("theme.fix", { count: failing.length })}
            </button>
            <span className="muted" style={{ fontSize: ".88em" }}>
              {t("theme.fixHint")}
            </span>
          </div>
        )}
      </div>
    </>
  );
}
