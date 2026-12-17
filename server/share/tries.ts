// Failed tries at an invite link, a code or a link for apps (limits.ts): how many a visitor may make, and noting one.
import { LIMITS, count, note, resetLimits } from "./limits";

/** True while this visitor may try again: eight failed invite/code attempts a minute each, and a limit overall. */
export function mayTry(client: string): boolean {
  return (
    count(`fail:${client}`, LIMITS.failsPerClient.ms) < LIMITS.failsPerClient.max &&
    count("fail:*", LIMITS.failsOverall.ms) < LIMITS.failsOverall.max
  );
}
export function failTry(client: string) {
  note(`fail:${client}`);
  note("fail:*");
}
/** For tests: forgets every count. */
export function resetTries() {
  resetLimits();
}
