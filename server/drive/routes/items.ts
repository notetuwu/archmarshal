// A drive's folders listed and changed: made, renamed, moved, deleted, written, uploaded to, shown in Explorer.
import { recordActivity, under } from "../activity";
import { list, mkdir, move, rename, reveal, saveUpload, trash, writeText } from "../files";
import { resolve } from "../safe";
import { sharesChanged } from "../../share/server";
import { followMove } from "../../share/store";
import { HttpError, items, type Ctx } from "./ctx";

/** Listing and changing. False when the request isn't one of these. */
export async function itemRoutes({ req, q, m, route, local, body, json, drive }: Ctx): Promise<boolean> {
  if (m === "GET" && route === "/list")
    return (
      json(200, {
        dir: q.get("dir") || "",
        entries: await list(drive().path, q.get("dir") || "", { q: q.get("q") || undefined }),
      }),
      true
    );
  if (m === "GET" && route === "/children")
    return (json(200, { children: (await list(drive().path, q.get("dir") || "")).filter((e) => e.dir) }), true);
  if (m === "POST" && route === "/mkdir") {
    const b = await body();
    return (json(200, { name: await mkdir(drive().path, String(b.dir || ""), String(b.name || "")) }), true);
  }
  if (m === "POST" && route === "/rename") {
    const b = await body(),
      d = drive();
    const to = await rename(d.path, String(b.dir || ""), String(b.from || ""), String(b.to || ""));
    // (Who it's shared with, and who it's closed to, goes along.)
    followMove(d.id, under(String(b.dir || ""), String(b.from || "")), under(String(b.dir || ""), to));
    void sharesChanged();
    // (The event stays with the thing under its new name, saying what it was called before.)
    recordActivity({
      drive: d.id,
      rel: under(String(b.dir || ""), to),
      what: "rename",
      detail: String(b.from || ""),
    });
    return (json(200, { name: to }), true);
  }
  if (m === "POST" && route === "/move") {
    const b = await body(),
      names = items(b),
      d = drive();
    if (!names.length) throw new HttpError(400, "Say what to move.");
    const moved = await move(d.path, String(b.from || ""), names, String(b.to || ""));
    for (const one of moved) followMove(d.id, under(String(b.from || ""), one.name), under(String(b.to || ""), one.to));
    void sharesChanged();
    for (const one of moved)
      recordActivity({
        drive: d.id,
        rel: under(String(b.to || ""), one.to),
        what: "move",
        detail: String(b.from || ""),
      });
    return (json(200, { moved: moved.map((x) => x.name) }), true);
  }
  if (m === "POST" && route === "/delete") {
    const names = items(await body()),
      d = drive();
    if (!names.length) throw new HttpError(400, "Say what to delete.");
    const moved = await trash(d.path, names);
    for (const rel of moved) recordActivity({ drive: d.id, rel, what: "delete" });
    return (json(200, { moved }), true);
  }
  if (m === "POST" && route === "/write") {
    const b = await body();
    return (
      json(200, {
        name: await writeText(
          drive().path,
          String(b.dir || ""),
          String(b.name || ""),
          String(b.content ?? ""),
          b.create === true,
        ),
      }),
      true
    );
  }
  if (m === "POST" && route === "/upload") {
    const d = drive(),
      dir = q.get("dir") || "";
    const out = await saveUpload(d.path, dir, q.get("name") || "", req);
    recordActivity({ drive: d.id, rel: under(dir, out.name), what: "upload" });
    return (json(200, out), true);
  }
  if (m === "POST" && route === "/reveal") {
    if (!local) throw new HttpError(403, "That opens a window on the computer: only from the computer itself.");
    const b = await body();
    await reveal(resolve(drive().path, b.path));
    return (json(200, { ok: true }), true);
  }
  return false;
}
