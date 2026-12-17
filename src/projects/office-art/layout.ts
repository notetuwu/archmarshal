// How big a room and its desks are: its width in its own units, the desk sizes, and where the desks stand.

// ---- A room ----
/** How wide a room is in its own units when it's shown `px` pixels wide: the screenshot's 389 from about 320 pixels
 *  on (it grows from there), less in a narrower place, down to what two big desks and the furniture need. */
export const unitsFor = (px: number) => Math.round(Math.max(296, Math.min(389, px / 0.82)));

/** How big desks can be, the biggest first. */
export const SIZES = [1, 0.8, 0.62, 0.54];
/** The biggest desks with which rooms for so many chats each fit into `height` (in the rooms' units, with `gap` between
 *  them); when none do, a size that's still easy to make out, and the rooms scroll. */
export function sizeFor(counts: number[], width: number, height: number, gap: number): number {
  return SIZES.find((s) => counts.reduce((sum, n) => sum + layout(n, width, s).height + gap, 0) <= height) ?? 0.62;
}
/** Where the desks stand, for so many chats: one row of big ones where they fit in one, else rows of desks of `size`. A row is
 *  filled up with empty desks, but for the board (`exact`): that has a seat for each chat and no more, in the middle. */
export function layout(
  n: number,
  width: number,
  size: number,
  exact = false,
): { at: [number, number][]; s: number; height: number } {
  const inner = width - 99,
    fits = (s: number) => Math.max(1, Math.floor((inner + 5) / (97 * s)));
  const s = n <= fits(1) ? 1 : size;
  const cols = fits(s),
    rows = Math.max(1, Math.ceil(n / cols)),
    pitch = inner / cols,
    wall = s > 0.7 ? 53 : 49;
  // (A room is never lower than its furniture: a lone row of small desks then stands in the middle of the floor.)
  const need = Math.round(wall + rows * 106 * s + 15),
    height = Math.max(174, need),
    top = wall + (height - need) * 0.45;
  const places = exact ? Math.max(1, n) : cols * rows,
    inRow = (i: number) => Math.min(cols, places - Math.floor(i / cols) * cols);
  const at = Array.from({ length: places }, (_, i): [number, number] => [
    width / 2 + ((i % cols) - (inRow(i) - 1) / 2) * pitch,
    top + Math.floor(i / cols) * 106 * s,
  ]);
  return { at, s, height };
}
