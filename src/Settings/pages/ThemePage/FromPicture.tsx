// A look made from a picture: its colours picked out and checked, put on the theme, the picture kept as the background
// if asked.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Upload } from "lucide-react";
import { COLOR_LABELS, type Theme, type ThemeColors } from "../../../../shared/theme";
import { post } from "../../../api";
import { fileToDataUrl, loadImage, pickFromImage } from "../../../palette";
import { COLOR_KEYS, named } from "./keys";
import type { Work } from "./useWork";

interface Pick {
  file: File;
  thumb: string;
  colors: ThemeColors;
  scheme: "dark" | "light";
}

interface Props {
  theme: Theme;
  onChange: (t: Theme) => void;
  work: Work;
}

export function FromPicture({ theme, onChange, work: { busy, setBusy, note, setNote, complain } }: Props) {
  const { t } = useTranslation("settings");
  const [pick, setPick] = useState<Pick | null>(null);
  /** Read a picked file: shrunk for the palette, and kept as it is for the server (the background). */
  const onPickFile = async (file: File | undefined) => {
    if (!file) return;
    setNote("");
    try {
      if (!file.type.startsWith("image/")) throw new Error(t("theme.notPicture"));
      const url = URL.createObjectURL(file);
      try {
        const { colors, scheme, thumb } = pickFromImage(await loadImage(url));
        setPick({ file, colors, scheme, thumb });
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch (e) {
      complain(e);
      setPick(null);
    }
  };
  /** Put the picture's colours on the theme — and, asked for, keep the picture itself as the background. */
  const usePick = async (asWall: boolean) => {
    if (!pick || busy) return;
    setBusy(true);
    setNote("");
    try {
      let wallpaper = theme.wallpaper;
      if (asWall) {
        if (pick.file.size > 18e6) throw new Error(t("theme.tooBig"));
        const { url } = await post<{ url: string }>("/api/wallpaper", {
          which: pick.scheme,
          data: await fileToDataUrl(pick.file),
        });
        wallpaper = { ...wallpaper, [pick.scheme]: `${url}?v=${Date.now()}` };
      }
      onChange({ ...theme, preset: "", scheme: pick.scheme, colors: pick.colors, wallpaper });
    } catch (e) {
      complain(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <h2>{t("theme.fromPicture")}</h2>
      <div className="box">
        <div className="row">
          <label className="btn">
            <Upload /> {t("theme.choosePicture")}
            <input
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                void onPickFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
          <span className="muted">{t("theme.fromPictureHint")}</span>
        </div>
        {note && <span style={{ color: "var(--warn)", fontSize: ".9em" }}>{note}</span>}
        {pick && (
          <div className="row" style={{ alignItems: "start", gap: 14 }}>
            <img
              src={pick.thumb}
              alt={t("theme.chosenAlt")}
              style={{
                width: 110,
                height: "auto",
                borderRadius: "var(--radius)",
                border: "1px solid var(--line)",
                flex: "none",
              }}
            />
            <div style={{ display: "grid", gap: 8, justifyItems: "start" }}>
              <div className="row" style={{ gap: 4 }}>
                {(Object.keys(pick.colors) as (keyof ThemeColors)[]).map((k) => (
                  <span
                    key={k}
                    title={named(t, COLOR_KEYS, k, COLOR_LABELS[k])}
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: 6,
                      background: pick.colors[k],
                      border: "1px solid var(--line-strong)",
                    }}
                  />
                ))}
              </div>
              <span className="muted">{pick.scheme === "dark" ? t("theme.pickDark") : t("theme.pickLight")}</span>
              <div className="row">
                <button className="btn primary" disabled={busy} onClick={() => void usePick(false)}>
                  {busy ? t("theme.applying") : t("theme.useColours")}
                </button>
                <button className="btn" disabled={busy} onClick={() => void usePick(true)}>
                  {t("theme.useBoth")}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
