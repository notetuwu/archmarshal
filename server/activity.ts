// What the apps' servers say they're doing (shared/activity.ts), passed on to the portal's page as it changes, over
// one long-lived answer (server-sent events). Kept in memory only: after a restart there's nothing in progress.
import type http from "node:http";
import { type Activity, LINGER, cleanActivity } from "../shared/activity";

const now = new Map<string, Activity>();
const ends = new Map<string, NodeJS.Timeout>();
const pages = new Set<http.ServerResponse>();
const key = (a: { app: string; id: string }) => `${a.app}\n${a.id}`;

/** Something else for the portal's pages over this same answer (Mail's desk, mail-desk.ts: a page has only so many
 *  connections to the server, so it isn't one more). How many pages got it. */
export function toPages(ev: object): number {
  tell(ev);
  return pages.size;
}
export const pagesOpen = () => pages.size;
/** Told when a page connects (again). */
const joining = new Set<() => void>();
export const onPageJoins = (fn: () => void) => {
  joining.add(fn);
};
function tell(ev: object) {
  for (const res of pages) {
    try {
      res.write(`data: ${JSON.stringify(ev)}\n\n`);
    } catch {
      pages.delete(res);
    }
  }
}
function drop(k: string) {
  const a = now.get(k);
  clearTimeout(ends.get(k));
  ends.delete(k);
  if (a && now.delete(k)) tell({ type: "clear", app: a.app, id: a.id });
}

/** POST /api/share/activity, from the server of the app `app`. */
export function report(app: string, body: unknown): boolean {
  const got = cleanActivity(app, "server", body);
  if (!got) return false;
  if ("clear" in got) {
    drop(key({ app, id: got.clear }));
    return true;
  }
  const k = key(got);
  now.set(k, got);
  clearTimeout(ends.get(k));
  // A finished one is shown a little while; a running one that's no longer told about is taken as gone.
  ends.set(
    k,
    setTimeout(() => drop(k), LINGER[got.state]),
  );
  tell({ type: "set", activity: got });
  return true;
}

/** GET /api/activity/events: what's under way now, then each change. */
export function activityEvents(req: http.IncomingMessage, res: http.ServerResponse) {
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
  res.write(`data: ${JSON.stringify({ type: "all", list: [...now.values()] })}\n\n`);
  pages.add(res);
  for (const fn of joining) fn();
  // (A comment now and then, so nothing in between closes a quiet connection.)
  const beat = setInterval(() => {
    try {
      res.write(": beat\n\n");
    } catch {
      /* gone */
    }
  }, 25_000);
  req.on("close", () => {
    clearInterval(beat);
    pages.delete(res);
  });
}
