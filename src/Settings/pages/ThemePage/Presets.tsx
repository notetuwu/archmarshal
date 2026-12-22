// The theme's presets to start from, each drawn small in its own colours and font.
import { useTranslation } from "react-i18next";
import { FONTS, PRESETS, type Theme } from "../../../../shared/theme";
import { named, PRESET_KEYS } from "./keys";

export function Presets({ theme, onChange }: { theme: Theme; onChange: (t: Theme) => void }) {
  const { t } = useTranslation("settings");
  return (
    <>
      <h2>{t("theme.presets")}</h2>
      <div className="presets">
        {Object.entries(PRESETS).map(([id, p]) => {
          const c = p.theme.colors;
          return (
            <button
              key={id}
              className={`preset${theme.preset === id ? " on" : ""}`}
              onClick={() =>
                onChange({
                  ...p.theme,
                  wallpaper: theme.wallpaper,
                  layout: theme.layout,
                  preset: id,
                  brand: theme.brand,
                  tagline: theme.tagline,
                })
              }
            >
              <div className="sw" style={{ background: c.bg }}>
                <i style={{ background: c.sidebar }} />
                <div>
                  <span style={{ background: c.accent, width: "55%" }} />
                  <span style={{ background: c.ink, width: "85%", opacity: 0.8 }} />
                  <span style={{ background: c.muted, width: "65%" }} />
                </div>
              </div>
              <b style={{ background: c.panel, color: c.ink, fontFamily: FONTS[p.theme.font].css }}>
                {named(t, PRESET_KEYS, id, p.name)}
              </b>
            </button>
          );
        })}
      </div>
    </>
  );
}
