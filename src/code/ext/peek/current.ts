// The one peek there is (a new one closes the last), kept here so every part of the peek sees the same.
import type { Model } from "./model";

let current: Model | null = null;
export const currentPeek = () => current;
export function setCurrentPeek(m: Model | null) {
  current = m;
}
