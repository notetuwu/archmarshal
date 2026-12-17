// What went wrong while reading aloud, for whoever shows it (the button that read, Settings).
let lastError = "";
const errorWatchers = new Set<(e: string) => void>();
export function failed(e: string) {
  lastError = e;
  for (const f of errorWatchers) f(e);
}
export function onSpeechError(fn: (e: string) => void): () => void {
  errorWatchers.add(fn);
  return () => {
    errorWatchers.delete(fn);
  };
}
export const speechError = () => lastError;
/** A new reading begins: the last trouble is forgotten. */
export const clearSpeechError = () => {
  lastError = "";
};
