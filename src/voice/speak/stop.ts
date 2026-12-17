// Holding what's being said (conversation mode: someone may be starting to talk), going on with it, and stopping it.
import { hushed, rs, setReading } from "./reading-state";
import { q, setSpeaking, unpause, waiting } from "./state";

/** Holds what's being said where it is, at once (conversation mode: someone may be starting to talk). The sound is
 *  the page's own (its AudioContext), so holding it is suspending that; resumeSpeaking goes on from the same place. */
export function pauseSpeaking(): void {
  if (q.paused || !q.speaking) return;
  q.paused = true;
  void q.ctx?.suspend().catch(() => {});
}
export function resumeSpeaking(): void {
  if (!q.paused) return;
  q.paused = false;
  void q.ctx?.resume().catch(() => {});
  for (const f of [...unpause]) f();
  unpause.clear();
}

/** Stops what's being said, and drops what's queued. */
export function stopSpeaking(): void {
  if (q.paused) resumeSpeaking();
  q.gen++;
  for (const l of q.lines) l.stop?.abort();
  q.lines = [];
  try {
    q.playing?.stop();
  } catch {
    /* already over */
  }
  q.playing = null;
  q.pumping = false;
  for (const f of [...waiting]) f();
  setSpeaking(false);
  if (rs.reading) {
    hushed.add(rs.reading.key);
    setReading(null);
  }
}
