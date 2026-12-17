// A picture behind the portal's own surfaces, one for dark and one for light, with how strong, blurred, fitted and
// placed it is.
import { useTranslation } from "react-i18next";
import { Upload } from "lucide-react";
import type { Theme, WallPos, Wallpaper } from "../../../../shared/theme";
import { post } from "../../../api";
import { formatNumber } from "../../../i18n/format";
import { fileToDataUrl } from "../../../palette";
import { FIT_KEYS, POS_KEYS } from "./keys";
import type { Work } from "./useWork";

interface Props {
  theme: Theme;
  onChange: (t: Theme) => void;
  work: Work;
}

export function Background({ theme, onChange, work: { busy, setBusy, setNote, complain } }: Props) {
  const { t } = useTranslation("settings");
  const setWall = (patch: Partial<Wallpaper>) => onChange({ ...theme, wallpaper: { ...theme.wallpaper, ...patch } });
  const uploadWall = async (which: "dark" | "light", file: File | undefined) => {
    if (!file || busy) return;
    setBusy(true);
    setNote("");
    try {
      if (!file.type.startsWith("image/")) throw new Error(t("theme.notPicture"));
      if (file.size > 18e6) throw new Error(t("theme.tooBig"));
      const { url } = await post<{ url: string }>("/api/wallpaper", { which, data: await fileToDataUrl(file) });
      setWall({ [which]: `${url}?v=${Date.now()}` });
    } catch (e) {
      complain(e);
    } finally {
      setBusy(false);
    }
  };
  const wp = theme.wallpaper;
  return (
    <>
      <h2>{t("theme.background")}</h2>
      <div className="box">
        <div className="grid2">
          {(["dark", "light"] as const).map((kind) => (
            <div className="field" key={kind}>
              {kind === "dark" ? t("theme.darkPicture") : t("theme.lightPicture")}
              <div className="row" style={{ gap: 8 }}>
                {wp[kind] ? (
                  <>
                    <img
                      src={wp[kind]}
                      alt={kind === "dark" ? t("theme.darkPicture") : t("theme.lightPicture")}
                      style={{
                        width: 84,
                        height: 52,
                        objectFit: "cover",
                        borderRadius: "var(--radius)",
                        border: "1px solid var(--line)",
                      }}
                    />
                    <button className="btn small" disabled={busy} onClick={() => setWall({ [kind]: "" })}>
                      {t("common:actions.remove")}
                    </button>
                  </>
                ) : (
                  <label className="btn small">
                    <Upload /> {t("theme.choose")}
                    <input
                      type="file"
                      accept="image/*"
                      hidden
                      onChange={(e) => {
                        void uploadWall(kind, e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                  </label>
                )}
              </div>
            </div>
          ))}
        </div>
        {(wp.dark || wp.light) && (
          <div className="grid2">
            <label className="field">
              {t("theme.strength")}
              <div className="range">
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={wp.strength}
                  onChange={(e) => setWall({ strength: Number(e.target.value) })}
                />
                <output>{formatNumber(wp.strength / 100, { style: "percent" })}</output>
              </div>
            </label>
            <label className="field">
              {t("theme.blur")}
              <div className="range">
                <input
                  type="range"
                  min={0}
                  max={24}
                  step={1}
                  value={wp.blur}
                  onChange={(e) => setWall({ blur: Number(e.target.value) })}
                />
                <output>{t("theme.px", { n: formatNumber(wp.blur) })}</output>
              </div>
            </label>
            <div className="field">
              {t("theme.fitLabel")}
              <div className="seg" style={{ justifySelf: "start" }}>
                {(["cover", "contain", "tile"] as const).map((f) => (
                  <button key={f} className={wp.fit === f ? "on" : ""} onClick={() => setWall({ fit: f })}>
                    {t(FIT_KEYS[f])}
                  </button>
                ))}
              </div>
            </div>
            <label className="field">
              {t("theme.position")}
              <select value={wp.pos} onChange={(e) => setWall({ pos: e.target.value as WallPos })}>
                {(
                  [
                    "center",
                    "top",
                    "bottom",
                    "left",
                    "right",
                    "top left",
                    "top right",
                    "bottom left",
                    "bottom right",
                  ] as WallPos[]
                ).map((pos) => (
                  <option key={pos} value={pos}>
                    {t(POS_KEYS[pos])}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        <span className="muted" style={{ fontSize: ".88em" }}>
          {t("theme.backgroundHint", { brand: theme.brand })}
        </span>
      </div>
    </>
  );
}
