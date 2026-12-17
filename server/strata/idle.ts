// Stopped when nobody uses it: the model that runs is stopped after the minutes Settings gives, counted by Strata.
import { readSettings } from "../store";
import { localPort } from "./cli";
import { chatsAtWork, strataUse } from "./serving";
import { live, stopServed } from "./state";
import { strataUpdate } from "./update";

// ---- Stopped when nobody uses it ------------------------------------------------------------------------------------------

/** `since`: when the model was last seen in use (or first seen running). Kept across this file being loaded again. */
const idle: { since: number; timer?: ReturnType<typeof setInterval> } = ((globalThis as any).__strataIdle ||= {
  since: 0,
});

/** When the running model will be stopped if nobody asks it anything until then (0: it won't be; nothing runs, or
 *  Settings says to keep it). "Use" is what Strata itself counts, so the trip planner's requests count like a chat's. */
export async function stopsAt(): Promise<number> {
  const mins = readSettings().ai.strataIdle;
  if (!mins || !localPort() || strataUpdate.running() || live.job?.phase === "running") {
    idle.since = 0;
    return 0;
  }
  const use = await strataUse();
  if (!use) {
    idle.since = 0;
    return 0;
  }
  const now = Date.now();
  if (!idle.since || use.busy || chatsAtWork()) idle.since = now;
  idle.since = Math.max(idle.since, Math.min(now, use.last));
  return idle.since + mins * 60_000;
}
clearInterval(idle.timer);
idle.timer = setInterval(async () => {
  try {
    const at = await stopsAt();
    if (!at || Date.now() < at) return;
    // (Looked at once more: a request may have come this very moment.)
    if ((await strataUse())?.busy || chatsAtWork() || live.job?.phase === "running") return;
    console.log(
      `Strata: nobody used the model for ${readSettings().ai.strataIdle} min; stopping it (Settings → Local models → Strata).`,
    );
    idle.since = 0;
    await stopServed();
  } catch {
    /* looked at again in half a minute */
  }
}, 30_000);
idle.timer.unref();
