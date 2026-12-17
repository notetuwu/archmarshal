// A theme made from a picture: its colours picked out (a median-cut palette over the pixels), told apart into the
// theme's places — the accent the liveliest colour, the surfaces from the picture's own tones — with every pair that
// carries text checked for readability (the WCAG ratios) and nudged until it passes. Pure functions over pixel data,
// so they can be tried without a browser.
// color.ts (colour maths), pixels.ts (the palette out of pixels), readable.ts (contrast checks and fixes),
// image.ts (a picture read from a file).
export { contrast, hexToRgb, mixHex, relLum, rgbToHex } from "./color";
export { paletteFromPixels } from "./pixels";
export {
  CHECKS,
  contrastReport,
  enforceAccent,
  enforceAccentInk,
  enforceInk,
  enforceMuted,
  fixColors,
} from "./readable";
export { fileToDataUrl, loadImage, pickFromImage } from "./image";
