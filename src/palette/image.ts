// A picture from a file or an address, shrunk onto a canvas and read for its palette.
import i18n from "i18next";
import type { ThemeColors } from "../../shared/theme";
import { paletteFromPixels } from "./pixels";

/** The picture shrunk onto a canvas and its pixels handed to paletteFromPixels; the shrunk picture comes back as a
 *  thumbnail to show beside the proposal. */
export function pickFromImage(img: HTMLImageElement): { colors: ThemeColors; scheme: "dark" | "light"; thumb: string } {
  const w = Math.max(1, Math.min(160, img.naturalWidth || img.width)),
    scale = w / (img.naturalWidth || img.width || 1);
  const h = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);
  const { colors, scheme } = paletteFromPixels(ctx.getImageData(0, 0, w, h).data, w, h);
  return { colors, scheme, thumb: cv.toDataURL("image/png") };
}
export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(i18n.t("contrast.openError", { ns: "common" })));
    img.src = src;
  });
}
export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error(i18n.t("contrast.readError", { ns: "common" })));
    r.readAsDataURL(file);
  });
}
