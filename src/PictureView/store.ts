// The pictures the viewer shows, kept once for the page: open a set, step through it, close it.
import { shotUrl } from "../loop/loop";

/** One picture of a set: what to show, and the words over it (a round, a file's name) and beside it. */
export interface Pic {
  src: string;
  title?: string;
  caption?: string;
}

let showing: { items: Pic[]; at: number } | null = null;
const subs = new Set<() => void>();
const emit = () => {
  for (const f of [...subs]) f();
};
export const subscribe = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};

/** Pictures to go through (arrows, keys, the strip along the bottom), starting at `index`. */
export function openPictures(items: Pic[], index = 0) {
  if (!items.length) return;
  showing = { items, at: Math.max(0, Math.min(index, items.length - 1)) };
  emit();
}
/** To picture `i` of the set (wrapping around). */
export function showAt(i: number) {
  if (!showing) return;
  const n = showing.items.length;
  showing = { items: showing.items, at: ((i % n) + n) % n };
  emit();
}
/** One picture back or forward (the arrow keys, the buttons at the sides, a swipe). */
export function step(by: number) {
  if (showing && showing.items.length > 1) showAt(showing.at + by);
}
export function closePictures() {
  if (!showing) return;
  showing = null;
  emit();
}

/** The pictures a chat's browser took (names served from /api/loop/<chat>/shot/…), in the order they were taken:
 *  a click on one of them opens them all here. */
export function openShotGallery(chatId: string, shots: { name: string; of?: string }[] | undefined, name: string) {
  const all = shots?.length ? shots : [{ name, of: "" }];
  openPictures(
    all.map((s) => ({ src: shotUrl(chatId, s.name), title: s.of || undefined })),
    Math.max(
      0,
      all.findIndex((s) => s.name === name),
    ),
  );
}

/** The set shown now (null: closed), for the viewer and its gestures. */
export const getShowing = () => showing;
