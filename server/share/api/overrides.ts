// Overrides over the shares, set and taken away.
import { recordActivity } from "../../drive/activity";
import { cleanEmail, removeOverride, setOverride } from "../store";
import { HttpError, type Ctx } from "./views";

/** Overrides. False when the request isn't one of these. */
export async function overrideRoutes({ req, p, m, body, json }: Ctx): Promise<boolean> {
  // Overrides over the shares (server/share/store/): what one address gets at one path, apart from the shares —
  // "view"/"upload" replace the shares' union there, "none" removes access. One per (drive, path, address); the
  // same one again only changes its role, and taking it away is back to the shares alone.
  if (p === "/api/drive-shares/overrides" && (m === "PUT" || m === "PATCH")) {
    const b = await body();
    const o = setOverride({
      drive: String(b?.drive || ""),
      rel: b?.rel === undefined || b?.rel === null ? "" : String(b.rel),
      email: b?.email,
      role: b?.role,
      may: b?.may,
    });
    recordActivity({
      drive: o.drive,
      rel: o.rel,
      what: "override",
      detail: `${o.email}: ${o.role}${o.may?.length ? ` + ${o.may.join(", ")}` : ""}`,
    });
    return (json(200, { override: o }), true);
  }
  if (p === "/api/drive-shares/overrides" && m === "DELETE") {
    const qs = new URL(req.url || "/", "http://own").searchParams;
    if (!removeOverride(qs.get("drive") || "", qs.get("rel") ?? "", qs.get("email")))
      throw new HttpError(404, "That override isn't here (any more).");
    recordActivity({
      drive: qs.get("drive") || "",
      rel: qs.get("rel") ?? "",
      what: "override",
      detail: `${cleanEmail(qs.get("email"))}: inheritance`,
    });
    return (json(200, { ok: true }), true); // (Its guest's next request answers with the shares alone.)
  }
  return false;
}
