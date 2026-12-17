// The sidebar's description, activity and "opened" (server/drive/notes.ts, activity.ts).
import { activityFor, lastOpened, recordActivity } from "../activity";
import { getNote, NOTE_MAX, setNote } from "../notes";
import { segments } from "../safe";
import { driveOf } from "../store";
import { HttpError, type Ctx } from "./ctx";

/** Notes and activity. False when the request isn't one of these. */
export async function sideRoutes({ q, m, route, body, json, drive }: Ctx): Promise<boolean> {
  // The sidebar's description, activity and "opened" (server/drive/notes.ts, activity.ts), behind the same check
  // as the rest of Drive: main.ts lets these through only from this computer's page or a paired phone.
  if (m === "GET" && route === "/notes") {
    const d = drive();
    return (json(200, getNote(d.id, segments(q.get("rel") || "").join("/"))), true);
  }
  if (m === "PUT" && route === "/notes") {
    const b = await body(),
      d = driveOf(String(b.drive || ""));
    const rel = segments(b.rel).join("/");
    if (typeof b.text !== "string") throw new HttpError(400, "A description is text.");
    if (b.text.length > NOTE_MAX)
      throw new HttpError(
        400,
        `That description is too long (${NOTE_MAX.toLocaleString("en-US")} characters at most).`,
      );
    const note = setNote(d.id, rel, b.text);
    recordActivity({ drive: d.id, rel, what: "desc" });
    return (json(200, { ok: true, updated: note.updated }), true);
  }
  if (m === "GET" && route === "/activity") {
    const d = drive();
    const rel = segments(q.get("rel") || "").join("/");
    return (
      json(200, { events: activityFor(d.id, rel, q.get("subtree") === "1"), lastOpened: lastOpened(d.id, rel) }),
      true
    );
  }
  if (m === "POST" && route === "/opened") {
    const b = await body(),
      d = driveOf(String(b.drive || ""));
    recordActivity({ drive: d.id, rel: segments(b.rel).join("/"), what: "open" });
    return (json(200, { ok: true }), true);
  }
  return false;
}
