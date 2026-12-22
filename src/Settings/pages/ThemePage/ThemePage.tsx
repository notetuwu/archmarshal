// The look of the portal and of the apps inside it: presets to start from, then every colour, the font, the corners
// and the spacing. A look can also be made from a picture (its colours picked out and checked), and a picture can sit
// behind the portal's own surfaces. Changes show at once (the page itself is the preview) and are saved by themselves.
import { useTranslation } from "react-i18next";
import { DEFAULT_THEME, type Theme } from "../../../../shared/theme";
import { Background } from "./Background";
import { Colours } from "./Colours";
import { FromPicture } from "./FromPicture";
import { LayoutBox } from "./LayoutBox";
import { Presets } from "./Presets";
import { Preview } from "./Preview";
import { TypeShape } from "./TypeShape";
import { useWork } from "./useWork";

export function ThemePage({ theme, onChange }: { theme: Theme; onChange: (t: Theme) => void }) {
  const { t } = useTranslation("settings");
  const set = (patch: Partial<Theme>) => onChange({ ...theme, preset: "", ...patch });
  const work = useWork();
  return (
    <>
      <p className="lead">{t("theme.lead", { brand: theme.brand })}</p>

      <Presets theme={theme} onChange={onChange} />
      <LayoutBox theme={theme} onChange={onChange} />
      <FromPicture theme={theme} onChange={onChange} work={work} />
      <Colours theme={theme} set={set} />
      <TypeShape theme={theme} set={set} />
      <Background theme={theme} onChange={onChange} work={work} />
      <Preview />

      <div className="row" style={{ marginTop: 18 }}>
        <button
          className="btn"
          onClick={() =>
            onChange({
              ...DEFAULT_THEME,
              brand: theme.brand,
              tagline: theme.tagline,
              wallpaper: theme.wallpaper,
              layout: theme.layout,
            })
          }
        >
          {t("theme.reset")}
        </button>
      </div>
    </>
  );
}
