// The version of the keys: bumped whenever a command's keys or the parts that run commands change, so React views
// (useKeysVersion) and the shortcut table follow.
import { useSyncExternalStore } from "react";

let version = 0;
const listeners = new Set<() => void>();
export const keysVersion = () => version;
export function bump() {
  version++;
  for (const l of listeners) l();
}
export function useKeysVersion() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
  );
}
