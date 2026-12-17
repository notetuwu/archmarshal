// The frame around the picture clicked in the message box: sizes to pick, its width, remove, and a handle to drag.
import { Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatNumber } from "../../i18n/format";
import type { Pictures } from "./usePictures";

interface Props {
  pic: HTMLImageElement;
  frame: { left: number; top: number; width: number; height: number };
  pictures: Pictures;
  touched: () => void;
}

export function PictureFrame({ pic, frame, pictures, touched }: Props) {
  const { t } = useTranslation("mail");
  const { setPic, sizeTo, maxWidth, resize } = pictures;
  return (
    <div className="pic-frame" style={{ left: frame.left, top: frame.top, width: frame.width, height: frame.height }}>
      <div className={`pic-bar${frame.top < 44 ? " below" : ""}`} onMouseDown={(e) => e.preventDefault()}>
        {(
          [
            ["compose.sizeSmall", 0.25],
            ["compose.sizeMedium", 0.5],
            ["compose.sizeLarge", 0.75],
            ["compose.sizeFull", 1],
          ] as const
        ).map(([label, share]) => (
          <button
            key={label}
            type="button"
            title={
              share === 1
                ? t("compose.sizeFullTip")
                : t("compose.sizeShareTip", { share: formatNumber(share, { style: "percent" }) })
            }
            onClick={() => {
              sizeTo(pic, Math.min(pic.naturalWidth || 9999, maxWidth() * share));
              touched();
            }}
          >
            {t(label)}
          </button>
        ))}
        <span>{t("compose.pixels", { width: formatNumber(Math.round(frame.width)) })}</span>
        <button
          type="button"
          title={t("compose.removePictureTip")}
          onClick={() => {
            pic.remove();
            setPic(null);
            touched();
          }}
        >
          <Trash2 />
        </button>
      </div>
      <span className="pic-handle" title={t("compose.resizeTip")} onPointerDown={(e) => resize(e, pic)} />
    </div>
  );
}
