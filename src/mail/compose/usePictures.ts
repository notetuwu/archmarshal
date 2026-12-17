// Pictures in the message box: put in at a size that fits the text (other files become attachments), resized by
// clicking one (its frame, the sizes, the handle), removed with Delete.
import { useEffect, useRef, useState } from "react";
import { dataUrl } from "./html";
import type { DraftCore } from "./useDraft";

export function usePictures(core: DraftCore) {
  const { editor, run, touched, attach } = core;
  /** The picture in the text that was clicked, to resize; `tick` places its frame again after a change or a scroll. */
  const [pic, setPic] = useState<HTMLImageElement | null>(null);
  const [, setTick] = useState(0);
  const body = useRef<HTMLDivElement>(null);
  /** Pictures into the text, at a size that fits it (they can be resized by clicking them). Others become attachments. */
  async function picture(list: Iterable<File>) {
    const rest: File[] = [];
    for (const f of list) {
      if (!/^image\/(png|jpeg|gif|webp)$/.test(f.type) || f.size >= 8e6) {
        rest.push(f);
        continue;
      }
      run("insertImage", await dataUrl(f));
    }
    for (const img of editor.current?.querySelectorAll<HTMLImageElement>("img:not([width])") || []) {
      const fit = () => {
        if (!img.getAttribute("width")) sizeTo(img, Math.min(img.naturalWidth || 600, 600, maxWidth()));
      };
      if (img.complete) fit();
      else img.addEventListener("load", fit, { once: true });
    }
    if (rest.length) attach(rest);
  }
  const maxWidth = () => Math.max(60, (editor.current?.clientWidth || 600) - 36);
  /** A picture's width, in pixels (as an attribute too: some mail programs only read that). */
  function sizeTo(img: HTMLImageElement, w: number) {
    const px = Math.round(Math.max(40, Math.min(w, maxWidth())));
    img.style.width = `${px}px`;
    img.style.height = "auto";
    img.setAttribute("width", String(px));
    img.removeAttribute("height");
    setTick((t) => t + 1);
  }
  function resize(e: React.PointerEvent, img: HTMLImageElement) {
    e.preventDefault();
    const x0 = e.clientX,
      w0 = img.getBoundingClientRect().width,
      el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => sizeTo(img, w0 + ev.clientX - x0);
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      touched();
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  }
  // Where the clicked picture is, inside the box around the text.
  const frame = (() => {
    if (!pic || !pic.isConnected || !body.current) return null;
    const r = pic.getBoundingClientRect(),
      b = body.current.getBoundingClientRect();
    return { left: r.left - b.left, top: r.top - b.top, width: r.width, height: r.height };
  })();
  useEffect(() => {
    if (!pic) return;
    const off = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPic(null);
      if ((e.key === "Delete" || e.key === "Backspace") && document.activeElement === editor.current) {
        e.preventDefault();
        pic.remove();
        setPic(null);
        touched();
      }
    };
    const again = () => setTick((t) => t + 1);
    window.addEventListener("keydown", off);
    window.addEventListener("resize", again);
    return () => {
      window.removeEventListener("keydown", off);
      window.removeEventListener("resize", again);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pic]);
  return { pic, setPic, setTick, body, picture, maxWidth, sizeTo, resize, frame };
}

export type Pictures = ReturnType<typeof usePictures>;
