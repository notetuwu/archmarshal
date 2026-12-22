// How the message box moves for a question of code mode: it grows upwards to hold it and shrinks again. (The chat keeps
// its end in view by itself while the room for it changes: ChatView/useFollowEnd.ts.)

/** How the box grows to hold a question and shrinks again: quick to start, settling gently. */
export const EASE = "cubic-bezier(.2, .8, .2, 1)",
  OPEN = 320,
  CLOSE = 180;
/** Nothing to animate while the chat isn't on screen, or when they've asked for less motion. */
export const still = (dock: HTMLElement) =>
  !dock.offsetHeight || matchMedia("(prefers-reduced-motion: reduce)").matches;
/** From shut to as tall as it is (or back): the box's top edge moves, since its foot stays where it is. */
export function resize(dock: HTMLElement, opening: boolean) {
  const shut = { height: "0px", paddingTop: "0px", paddingBottom: "0px", marginBottom: "0px", opacity: 0 };
  const style = getComputedStyle(dock);
  const full = {
    height: `${dock.offsetHeight}px`,
    paddingTop: style.paddingTop,
    paddingBottom: style.paddingBottom,
    marginBottom: style.marginBottom,
    opacity: 1,
  };
  dock.classList.add("moving");
  return dock.animate(opening ? [shut, full] : [full, shut], {
    duration: opening ? OPEN : CLOSE,
    easing: EASE,
    fill: opening ? "none" : "forwards",
  });
}
