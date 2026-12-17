// The drives themselves, the pinned folders, and the colours folders wear (server/drive/folder-colours.ts).
import { clearFolderColour, folderColour, folderColours, setFolderColour } from "../folder-colours";
import { SYSTEM_DISK } from "../private";
import { segments } from "../safe";
import {
  addDrive,
  addPin,
  availableDrives,
  driveOf,
  HEX,
  removeDrive,
  removePin,
  renameDrive,
  setColor,
  settings,
} from "../store";
import { HttpError, type Ctx } from "./ctx";

/** Drives, pins and folder colours. False when the request isn't one of these. */
export async function setupRoutes({ q, m, route, body, json, drive }: Ctx): Promise<boolean> {
  if (m === "GET" && route === "/state") return (json(200, settings()), true);
  if (m === "GET" && route === "/available")
    return (json(200, { available: availableDrives(), system: SYSTEM_DISK }), true);
  if (m === "POST" && route === "/drives") {
    const b = await body();
    return (json(200, addDrive(String(b.name || ""), String(b.path || ""))), true);
  }
  if (m === "DELETE" && route === "/drives") {
    removeDrive(q.get("id") || "");
    return (json(200, settings()), true);
  }
  if (m === "POST" && route === "/drives/rename") {
    const b = await body();
    renameDrive(String(b.id || ""), String(b.name || ""));
    return (json(200, settings()), true);
  }
  if (m === "POST" && route === "/drives/color") {
    const b = await body();
    setColor(String(b.id || ""), b.color);
    return (json(200, settings()), true);
  }
  if (m === "POST" && route === "/pin") {
    const b = await body();
    return (json(200, addPin(String(b.drive || ""), String(b.rel || ""))), true);
  }
  if (m === "POST" && route === "/unpin") {
    removePin(q.get("id") || "");
    return (json(200, settings()), true);
  }

  // The colours folders wear (server/drive/folder-colours.ts): every colour of one drive, or one folder's; giving
  // one and taking one away. The colour is a hex string; the path goes through segments like every other path here.
  if (m === "GET" && route === "/folder-colours") {
    const d = drive(),
      rel = q.get("rel");
    if (rel === null || rel === "") return (json(200, { colours: folderColours(d.id) }), true);
    return (json(200, { colour: folderColour(d.id, segments(rel).join("/")) }), true);
  }
  if (m === "PUT" && route === "/folder-colours") {
    const b = await body(),
      d = driveOf(String(b.drive || ""));
    const rel = segments(b.rel).join("/");
    if (typeof b.color !== "string" || !HEX.test(b.color)) throw new HttpError(400, "A colour is #rrggbb.");
    setFolderColour(d.id, rel, b.color.toLowerCase());
    return (json(200, { ok: true }), true);
  }
  if (m === "DELETE" && route === "/folder-colours") {
    const d = drive();
    clearFolderColour(d.id, segments(q.get("rel") || "").join("/"));
    return (json(200, { ok: true }), true);
  }
  return false;
}
