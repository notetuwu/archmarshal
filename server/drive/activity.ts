// What happened to a file or folder (the Drive sidebar's Activity tab), kept in data/drive-activity.json as an
// append-only list of DriveActivityEvent (shared/drive.ts): only ever added, never changed; the oldest go past 20,000. The owner's
// routes (server/drive/routes.ts), the share server's guest uploads (server/share/guest.ts) and the sharing routes
// (server/share/api.ts) record here; the page reads one item's events back through GET /api/drive/activity, newest
// first and capped. Recording never breaks the action it follows: a bad path or a full disk skips the event.
import fs from "node:fs";
import path from "node:path";
import { DATA } from "../store";
import type { DriveActivityEvent } from "../../shared/drive";
import { segments } from "./safe";

const FILE = () => path.join(DATA, "drive-activity.json");
/** How many events one item's list answers with at most (the newest that many). */
export const ACTIVITY_CAP = 200;

function readAll(): DriveActivityEvent[] {
  try {
    const list = JSON.parse(fs.readFileSync(FILE(), "utf8"));
    return Array.isArray(list)
      ? list.filter(
          (e): e is DriveActivityEvent =>
            !!e &&
            typeof e.at === "number" &&
            typeof e.drive === "string" &&
            typeof e.rel === "string" &&
            typeof e.what === "string",
        )
      : [];
  } catch {
    return [];
  }
}

/** Events kept in all: past it the oldest go (the whole list is read and written for each one). */
const KEEP = 20_000;
/** What guests did, and programs with a link for apps, kept among them: past it theirs go first, so no guest can push out
 *  what the owner did. */
const KEEP_GUESTS = 10_000;

/** The path a thing ends at under `rel` with `name` appended ("" for a drive's top). */
export const under = (rel: string, name: string) => (rel ? `${rel}/${name}` : name);

/** Adds one event. `who` defaults to "me" (the person's own doing; a guest's upload says "guest:<email>"). Never
 *  throws: an event that can't be kept (a path that isn't plain, a data folder that won't take it) is skipped, so a
 *  rename or an upload is never refused because its trace could not be written. */
type NewEvent = { drive: string; rel: unknown; who?: string; what: DriveActivityEvent["what"]; detail?: string };
export const recordActivity = (ev: NewEvent): void => recordAll([ev]);
/** The same for many at once: the list is read and written once for all of them. (Once for each, a guest moving 200 files
 *  to and fro kept the whole program busy.) */
export function recordAll(evs: NewEvent[]): void {
  const events = evs.flatMap((ev): DriveActivityEvent[] => {
    let rel: string;
    try {
      rel = segments(ev.rel).join("/");
    } catch {
      return [];
    }
    return [
      {
        at: Date.now(),
        drive: String(ev.drive || ""),
        rel,
        who: ev.who || "me",
        what: ev.what,
        detail: String(ev.detail ?? "").slice(0, 300),
      },
    ];
  });
  if (!events.length) return;
  try {
    let list = [...readAll(), ...events];
    const guests = (e: DriveActivityEvent) => /^(guest|app):/.test(String(e.who || ""));
    let over = list.filter(guests).length - KEEP_GUESTS;
    if (over > 0) list = list.filter((e) => !(guests(e) && over-- > 0));
    fs.mkdirSync(DATA, { recursive: true });
    fs.writeFileSync(FILE(), JSON.stringify(list.slice(-KEEP)));
  } catch {
    /* the event is skipped; the action stands */
  }
}

/** One drive's events at `rel` — or, with `subtree`, at everything under it (a folder's own history and its
 *  children's) — newest first, at most ACTIVITY_CAP of them. (The list is reversed before the sort, so events of
 *  the same millisecond — a burst of them — still come out the way they were made.) */
export function activityFor(drive: string, rel: unknown, subtree: boolean): DriveActivityEvent[] {
  let r: string;
  try {
    r = segments(rel).join("/");
  } catch {
    return [];
  }
  const below = r ? `${r}/` : "";
  return readAll()
    .filter((e) => e.drive === drive && (e.rel === r || (subtree && below && e.rel.startsWith(below))))
    .reverse()
    .sort((a, b) => b.at - a.at)
    .slice(0, ACTIVITY_CAP);
}

/** When `rel` was last opened (the newest "open" event's time for exactly that path), or 0 when it never was. */
export function lastOpened(drive: string, rel: unknown): number {
  let r: string;
  try {
    r = segments(rel).join("/");
  } catch {
    return 0;
  }
  let at = 0;
  for (const e of readAll()) if (e.drive === drive && e.rel === r && e.what === "open" && e.at > at) at = e.at;
  return at;
}
