// The zoom steps of a picture in code mode's previews, and a small clamp both the canvas and the web view use.
export const ZOOMS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16];
export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
