// The files the finder (useFinder.tsx) looks through: those of the code view that's shown, which gives them while it's
// there (CodeSpace/goToFile.tsx).
import type { PickItem } from "../commands";

export interface FileSource {
  el: () => HTMLElement | null;
  /** The files that fit what's typed (nothing: the ones opened lately first). */
  find: (query: string) => PickItem[];
  open: (it: PickItem) => void;
  /** The finder is open: its list is asked for again when more files are found. */
  looking: (on: boolean) => void;
}
const sources = new Set<FileSource>();
export function giveFiles(s: FileSource) {
  sources.add(s);
  return () => void sources.delete(s);
}
export const filesShown = () => [...sources].find((s) => s.el()?.checkVisibility());
