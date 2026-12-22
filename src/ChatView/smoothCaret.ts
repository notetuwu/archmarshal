// The message box's text cursor, drawn by the page so it glides to its next place (Settings → Theme → Motion). Where it
// goes is measured on a copy of the field's text that nobody sees. While text is selected, or put together by an input
// method, the browser's own cursor shows. A key brings several events (the text, the selection, the field's size):
// it's drawn once for them, just before the page is painted, and how long it glides follows the typing (caretPace.ts).
import { useLayoutEffect, useRef, type RefObject } from "react";
import { caretPace } from "../caretPace";

const COPIED = [
  "fontFamily",
  "fontSize",
  "fontWeight",
  "fontStyle",
  "fontFeatureSettings",
  "letterSpacing",
  "lineHeight",
  "tabSize",
  "textIndent",
  "wordSpacing",
] as const;

/** The copy wears what the field wears. */
function dress(box: HTMLTextAreaElement, copy: HTMLElement) {
  const css = getComputedStyle(box);
  for (const k of COPIED) copy.style[k] = css[k];
  copy.style.padding = css.padding;
  copy.style.width = `${box.clientWidth}px`;
}

/** Where the cursor stands in the field's text: from the field's top left, before scrolling. */
function measure(box: HTMLTextAreaElement, copy: HTMLElement, mark: HTMLElement) {
  // (The rest of the word stands behind it, so a word that wraps does so in the copy too.)
  const rest = /^\S*/.exec(box.value.slice(box.selectionStart))![0];
  copy.replaceChildren(box.value.slice(0, box.selectionStart), mark, rest);
  return { x: mark.offsetLeft, y: mark.offsetTop, h: mark.offsetHeight };
}

export function useSmoothCaret(box: RefObject<HTMLTextAreaElement | null>, text: string) {
  const update = useRef(() => {});
  useLayoutEffect(() => {
    const el = box.current,
      host = el?.parentElement;
    if (!el || !host) return;
    // (Drawn in the box around the field, so it goes where the box goes: the terminal pushes it up, a message grows.)
    if (getComputedStyle(host).position === "static") host.style.position = "relative";
    const caret = document.createElement("i"),
      copy = document.createElement("div"),
      mark = document.createElement("span"),
      pace = caretPace();
    mark.textContent = "\u200b";
    caret.className = "caret-glide";
    caret.hidden = true;
    copy.setAttribute("aria-hidden", "true");
    copy.style.cssText =
      "position:absolute;top:0;left:0;height:0;overflow:hidden;visibility:hidden;white-space:pre-wrap;overflow-wrap:break-word;box-sizing:border-box;pointer-events:none;contain:layout style paint";
    host.append(copy, caret);
    let composing = false,
      still = 0,
      frame = 0,
      worn = false,
      place = "";
    const paint = () => {
      frame = 0;
      const on =
        document.documentElement.dataset.caret === "smooth" &&
        document.activeElement === el &&
        !composing &&
        !el.readOnly &&
        el.selectionStart === el.selectionEnd;
      el.classList.toggle("caret-own", on);
      if (!on) return void (caret.hidden = true);
      if (!worn) dress(el, copy);
      worn = true;
      const at = measure(el, copy, mark),
        top = at.y - el.scrollTop,
        was = caret.hidden;
      // (Scrolled out of the field: nothing to draw.)
      if (top < -at.h / 2 || top > el.clientHeight - at.h / 2) return void (caret.hidden = true);
      const to = `translate(${el.offsetLeft + at.x}px, ${el.offsetTop + top + at.h * 0.05}px)`;
      // (Where it already is, or is gliding to: left alone, or the glide would start over.)
      if (!was && to === place) return;
      place = to;
      caret.style.height = `${Math.round(at.h * 0.9)}px`;
      // (It comes to where it's first seen without a glide.)
      const ms = pace();
      caret.style.transitionDuration = `${was ? 0 : ms}ms`;
      caret.hidden = false;
      caret.style.transform = to;
      caret.classList.remove("still");
      clearTimeout(still);
      still = window.setTimeout(() => caret.classList.add("still"), 60);
    };
    const draw = () => {
      frame ||= requestAnimationFrame(paint);
    };
    /** The field's look or size may be another: the copy is dressed again. */
    const anew = () => {
      worn = false;
      draw();
    };
    update.current = draw;
    const start = () => {
      composing = true;
      draw();
    };
    const end = () => {
      composing = false;
      draw();
    };
    const sized = new ResizeObserver(anew);
    // (The box around it too: something above the field moves it without changing its size.)
    sized.observe(el);
    if (el.parentElement) sized.observe(el.parentElement);
    document.addEventListener("selectionchange", draw);
    for (const e of ["blur", "scroll", "input"]) el.addEventListener(e, draw);
    el.addEventListener("focus", anew);
    el.addEventListener("compositionstart", start);
    el.addEventListener("compositionend", end);
    draw();
    return () => {
      sized.disconnect();
      clearTimeout(still);
      cancelAnimationFrame(frame);
      document.removeEventListener("selectionchange", draw);
      for (const e of ["blur", "scroll", "input"]) el.removeEventListener(e, draw);
      el.removeEventListener("focus", anew);
      el.removeEventListener("compositionstart", start);
      el.removeEventListener("compositionend", end);
      el.classList.remove("caret-own");
      caret.remove();
      copy.remove();
    };
  }, [box]);
  useLayoutEffect(() => update.current(), [text]);
}
