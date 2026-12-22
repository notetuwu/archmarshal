// The message box's text cursor, drawn by the page so it glides to its next place (Settings → Theme → Motion). Where it
// goes is measured on a copy of the field's text that nobody sees. While text is selected, or put together by an input
// method, the browser's own cursor shows. A key brings several events (the text, the selection, the field's size):
// it's drawn once for them, just before the page is painted. How it moves is in caretGlide.ts; it glides within the
// text, so when the text scrolls or the box moves, it goes along at once.
import { useLayoutEffect, useRef, type RefObject } from "react";
import { caretGlide } from "../caretGlide";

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
function measure(box: HTMLTextAreaElement, before: Text, mark: HTMLElement, after: Text) {
  // (The rest of the word stands behind it, so a word that wraps does so in the copy too. Only the texts change, no
  // element comes or goes: that would have the browser work out the styles around it again with every key.)
  before.data = box.value.slice(0, box.selectionStart);
  after.data = /^\S*/.exec(box.value.slice(box.selectionStart))![0];
  return { x: mark.offsetLeft, y: mark.offsetTop, h: mark.offsetHeight };
}

export function useSmoothCaret(box: RefObject<HTMLTextAreaElement | null>, text: string) {
  const update = useRef(() => {});
  useLayoutEffect(() => {
    const el = box.current,
      host = el?.parentElement;
    if (!el || !host) return;
    const caret = document.createElement("i"),
      copy = document.createElement("div"),
      mark = document.createElement("span"),
      [before, after] = [new Text(), new Text()],
      // Where the text begins, seen from the box.
      from = { x: 0, y: 0 };
    const glide = caretGlide((x, y) => {
      caret.style.transform = `translate(${from.x + x}px, ${from.y + y}px)`;
    });
    mark.textContent = "\u200b";
    caret.className = "caret-glide";
    caret.hidden = true;
    copy.setAttribute("aria-hidden", "true");
    copy.style.cssText =
      "position:absolute;top:0;left:0;height:0;overflow:hidden;visibility:hidden;white-space:pre-wrap;overflow-wrap:break-word;box-sizing:border-box;pointer-events:none;contain:layout style paint";
    copy.append(before, mark, after);
    host.append(copy, caret);
    let composing = false,
      still = 0,
      frame = 0,
      worn = false,
      place = "";
    const hide = () => {
      glide.stop();
      caret.hidden = true;
    };
    const paint = () => {
      frame = 0;
      const on =
        document.documentElement.dataset.caret === "smooth" &&
        document.activeElement === el &&
        !composing &&
        !el.readOnly &&
        el.selectionStart === el.selectionEnd;
      el.classList.toggle("caret-own", on);
      if (!on) return hide();
      if (!worn) {
        // (Drawn in the box around the field, so it goes where the box goes: the terminal pushes it up, a message grows.
        // Asked only now: a project's chat is made before it's on the page, where nothing has a style yet.)
        if (getComputedStyle(host).position === "static") host.style.position = "relative";
        dress(el, copy);
      }
      worn = true;
      const at = measure(el, before, mark, after),
        top = at.y - el.scrollTop,
        was = !!caret.hidden;
      // (Scrolled out of the field: nothing to draw.)
      if (top < -at.h / 2 || top > el.clientHeight - at.h / 2) return hide();
      const to = [at.x, at.y, el.offsetLeft, el.offsetTop - el.scrollTop].join();
      if (!was && to === place) return;
      place = to;
      caret.style.height = `${Math.round(at.h * 0.9)}px`;
      caret.hidden = false;
      from.x = el.offsetLeft;
      from.y = el.offsetTop - el.scrollTop + at.h * 0.05;
      // (It comes to where it's first seen without a glide.)
      glide.to(at.x, at.y, was);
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
      glide.stop();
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
