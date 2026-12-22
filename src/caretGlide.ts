// How the gliding text cursor (Settings → Theme → Motion) moves, in the message box and the code editor: with every
// picture the screen shows it goes a part of the way that's left. A new place while it's on its way only changes where
// it goes: it never stops and starts over between two keys, and stays within about a letter of the quickest typing.

/** After this long (ms) about two thirds of the way are done, after three times that all but a twentieth. */
const PACE = 26;
/** The first step, taken at once: the key is answered in the same picture. */
const FIRST = 10;

const still = matchMedia("(prefers-reduced-motion: reduce)");

/** `put` draws the cursor at a place. `to` sends it to another (`atOnce`: without a glide). */
export function caretGlide(put: (x: number, y: number) => void) {
  let x = 0,
    y = 0,
    goalX = 0,
    goalY = 0,
    frame = 0,
    last = 0;
  const step = (ms: number) => {
    const part = 1 - Math.exp(-ms / PACE);
    x += (goalX - x) * part;
    y += (goalY - y) * part;
    if (Math.abs(goalX - x) < 0.3 && Math.abs(goalY - y) < 0.3) [x, y] = [goalX, goalY];
    put(x, y);
  };
  const go = (now: number) => {
    step(Math.max(0, now - last));
    last = now;
    frame = x === goalX && y === goalY ? 0 : requestAnimationFrame(go);
  };
  const stop = () => {
    cancelAnimationFrame(frame);
    frame = 0;
  };
  return {
    to(nextX: number, nextY: number, atOnce = false) {
      [goalX, goalY] = [nextX, nextY];
      if (atOnce || still.matches) {
        stop();
        [x, y] = [goalX, goalY];
        return put(x, y);
      }
      // (On its way already: the next picture takes it towards the new place. Drawn all the same: what `put` counts from
      // may have moved.)
      if (frame || (x === goalX && y === goalY)) return put(x, y);
      step(FIRST);
      last = performance.now();
      frame = requestAnimationFrame(go);
    },
    stop,
  };
}
