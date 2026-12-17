// The tools under a preview's picture: a light or dark ground, fit or real size, and zooming out and in.
import { useTranslation } from "react-i18next";
import { Minus, Moon, Plus, Sun } from "lucide-react";
import { formatNumber } from "../../i18n/format";
import { ZOOMS } from "./zoom";

export function CanvasTools({
  ground,
  back,
  setBack,
  view,
  setView,
  zoom,
  zoomTo,
  step,
}: {
  ground?: boolean;
  back: "" | "light" | "dark";
  setBack: (b: "" | "light" | "dark") => void;
  view: { z: number; x: number; y: number } | null;
  setView: (v: null) => void;
  zoom: number;
  zoomTo: (z: number) => void;
  step: (dir: number) => void;
}) {
  const { t } = useTranslation("code");
  return (
    <div className="cs-canvas-tools">
      {ground && (
        <>
          <button
            type="button"
            className={`icon-btn${back === "light" ? " on" : ""}`}
            aria-pressed={back === "light"}
            title={t("previews.lightTip")}
            onClick={() => setBack(back === "light" ? "" : "light")}
          >
            <Sun />
          </button>
          <button
            type="button"
            className={`icon-btn${back === "dark" ? " on" : ""}`}
            aria-pressed={back === "dark"}
            title={t("previews.darkTip")}
            onClick={() => setBack(back === "dark" ? "" : "dark")}
          >
            <Moon />
          </button>
          <i />
        </>
      )}
      <div className="seg">
        <button
          type="button"
          className={view == null ? "on" : ""}
          title={t("previews.fitTip")}
          onClick={() => setView(null)}
        >
          {t("previews.fit")}
        </button>
        <button
          type="button"
          className={view && Math.abs(view.z - 1) < 0.001 ? "on" : ""}
          title={t("previews.actualTip")}
          onClick={() => zoomTo(1)}
        >
          1:1
        </button>
      </div>
      <button
        type="button"
        className="icon-btn"
        title={t("previews.zoomOutTip")}
        disabled={zoom <= ZOOMS[0]}
        onClick={() => step(-1)}
      >
        <Minus />
      </button>
      <span className="cs-zoom" title={t("previews.zoomTip")}>
        {formatNumber(Math.round(zoom * 100) / 100, { style: "percent" })}
      </span>
      <button
        type="button"
        className="icon-btn"
        title={t("previews.zoomInTip")}
        disabled={zoom >= ZOOMS[ZOOMS.length - 1]}
        onClick={() => step(1)}
      >
        <Plus />
      </button>
    </div>
  );
}
