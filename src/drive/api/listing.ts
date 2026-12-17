// A folder's listing as the sidebar's parts read it (Details' counts, the preview card's first items): asked once when
// both ask for the same folder at the same time, and that answer given to both (kept a moment after it came).
import type { DriveEntry } from "../../../shared/drive";
import { get, q } from "./requests";

type Listing = { entries: DriveEntry[] };
/** How long an answer is given again after it came: long enough for the parts drawn together, short enough that a
 *  change (which reads the folder again) is never answered from before it. */
const KEEP_MS = 800;
const asked = new Map<string, Promise<Listing>>();

export function listFolder(drive: string, rel: string): Promise<Listing> {
  const path = `/list${q(drive)}&dir=${encodeURIComponent(rel)}`;
  const had = asked.get(path);
  if (had) return had;
  const p = get<Listing>(path);
  asked.set(path, p);
  const forget = () => setTimeout(() => asked.get(path) === p && asked.delete(path), KEEP_MS);
  p.then(forget, () => asked.get(path) === p && asked.delete(path));
  return p;
}
