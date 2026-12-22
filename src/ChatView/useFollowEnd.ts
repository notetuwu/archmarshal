// The log follows the answer down as it's written, until the person scrolls up; it follows again once they're back at
// the end. What they do is told by their own hand (the wheel, a finger, the keys, the scroll bar) and by which way the
// log went, never only by how near the end it is: while an answer grew, a first small step up was still "near the
// end", and the next word took them back down.
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import type { C1 } from "./ctx";

/** This near the end counts as at it, for someone scrolling down. */
const NEAR = 40;

/** Whether something between `el` and the log still scrolls up by itself (a long output, a to-do list): the wheel is
 *  that one's then. */
function innerScrolls(el: Element | null, log: HTMLElement) {
  for (; el && el !== log; el = el.parentElement)
    if (el.scrollTop > 0 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return true;
  return false;
}

export function useFollowEnd(c: C1) {
  const { log, stick, messages } = c;
  /** Where the log was, and how tall what's in it, when it was last looked at. */
  const was = useRef({ top: 0, tall: 0 }),
    held = useRef(0);
  const note = (el: HTMLElement) => (was.current = { top: el.scrollTop, tall: el.scrollHeight });
  /** To the end, when it follows; kept there over the next frames (the messages above are only laid out near the
   *  window, chatlog.css, so the height can still change after the jump). */
  const toEnd = useCallback(() => {
    cancelAnimationFrame(held.current);
    let n = 5;
    const hold = () => {
      const el = log.current;
      if (!el || !stick.current || --n < 0) return;
      if (el.scrollHeight - el.scrollTop - el.clientHeight > 1) el.scrollTop = el.scrollHeight;
      note(el);
      held.current = requestAnimationFrame(hold);
    };
    hold();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => toEnd(), [messages, toEnd]);
  const onScroll = useCallback(() => {
    const el = log.current;
    if (!el) return;
    const { top, tall } = was.current,
      up = el.scrollTop < top - 1,
      left = el.scrollHeight - el.scrollTop - el.clientHeight;
    // (Going up because there's less in it now, a step that folded, isn't the person's doing.)
    if (up && el.scrollHeight >= tall) stick.current = false;
    else if (!up && el.scrollTop > top + 1 && left < NEAR) stick.current = true;
    note(el);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Their hand, before the log has moved at all. (An empty chat has no log yet: `shown` says when there is one.)
  const shown = !!messages.length;
  useEffect(() => {
    const el = log.current;
    if (!el) return;
    let y = 0;
    const letGo = (from: EventTarget | null) => {
      if (el.scrollTop > 0 && !innerScrolls(from as Element | null, el)) stick.current = false;
    };
    const wheel = (e: WheelEvent) => e.deltaY < 0 && !e.ctrlKey && letGo(e.target),
      touch = (e: TouchEvent) => (y = e.touches[0]?.clientY ?? 0),
      drag = (e: TouchEvent) => (e.touches[0]?.clientY ?? 0) > y + 4 && letGo(e.target),
      key = (e: KeyboardEvent) => /^(ArrowUp|PageUp|Home)$/.test(e.key) && e.target === el && letGo(null),
      // (The scroll bar: a press on the log itself, right of what's in it.)
      press = (e: PointerEvent) => e.target === el && e.offsetX >= el.clientWidth && letGo(null);
    const quiet = { passive: true } as const;
    el.addEventListener("wheel", wheel, quiet);
    el.addEventListener("touchstart", touch, quiet);
    el.addEventListener("touchmove", drag, quiet);
    el.addEventListener("keydown", key);
    el.addEventListener("pointerdown", press);
    // (Its text wraps anew when the room for it changes, as when the code comes beside it: the end stays in view.)
    const room = new ResizeObserver(() => stick.current && toEnd());
    room.observe(el);
    return () => {
      room.disconnect();
      cancelAnimationFrame(held.current);
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("touchstart", touch);
      el.removeEventListener("touchmove", drag);
      el.removeEventListener("keydown", key);
      el.removeEventListener("pointerdown", press);
    };
  }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps
  return { toEnd, onScroll };
}
