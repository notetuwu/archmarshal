// How long the gliding text cursor (Settings → Theme → Motion) takes to its next place, in the message box and the code
// editor: a part of the time since it last moved. A lone key or a click glides; keys that come quickly, or one held
// down, are followed at once, so the cursor never trails behind what's typed.
const LONGEST = 90;

export function caretPace() {
  let last = 0;
  return () => {
    const at = performance.now(),
      gap = at - last;
    last = at;
    const ms = Math.min(LONGEST, gap * 0.35);
    // (Under two frames there's nothing to see of a glide.)
    return ms < 24 ? 0 : Math.round(ms);
  };
}
