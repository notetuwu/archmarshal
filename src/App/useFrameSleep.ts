// Apps' pages that stay out of sight let go of their memory: a page hidden for SLEEP_AFTER is unloaded (its frame
// taken off the page), unless the app is busy (Activity.tsx), and loaded again, at the address it was opened with,
// when it's shown again. (An app's page shares this page's process, so a map left open behind a chat weighs on both.)
import { useEffect, useRef, useState } from "react";

export const SLEEP_AFTER = 15 * 60_000;
/** A busy app is looked at again this long after. */
const AGAIN = 60_000;

/** The apps (by id) whose pages are unloaded now. `open`: the apps with a frame; `shown`: the one in front ("" for
 *  none); `busy`: whether an app is at work. */
export function useFrameSleep(open: string[], shown: string, busy: (id: string) => boolean) {
  const [asleep, setAsleep] = useState<ReadonlySet<string>>(() => new Set());
  const timers = useRef(new Map<string, number>());
  const asleepNow = useRef(asleep);
  asleepNow.current = asleep;
  const busyNow = useRef(busy);
  busyNow.current = busy;
  const key = open.join("\n");
  useEffect(() => {
    const t = timers.current;
    // The one in front wakes, and isn't counted down.
    if (shown) {
      clearTimeout(t.get(shown));
      t.delete(shown);
      setAsleep((was) => {
        if (!was.has(shown)) return was;
        const now = new Set(was);
        now.delete(shown);
        return now;
      });
    }
    for (const id of open) {
      if (id === shown || t.has(id) || asleepNow.current.has(id)) continue;
      const wait = (ms: number) =>
        t.set(
          id,
          window.setTimeout(() => {
            if (busyNow.current(id)) return wait(AGAIN);
            t.delete(id);
            setAsleep((was) => new Set(was).add(id));
          }, ms),
        );
      wait(SLEEP_AFTER);
    }
    for (const [id, n] of t)
      if (!open.includes(id)) {
        clearTimeout(n);
        t.delete(id);
      }
  }, [key, shown]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = timers.current;
    return () => t.forEach((n) => clearTimeout(n));
  }, []);
  return asleep;
}
