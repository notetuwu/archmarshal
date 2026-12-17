// The end of a new version of a file (PUT /api/drive/file from a link for apps): checked again, the old one to the
// trash and the new one in its place, never over another file.
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { recordActivity } from "../../drive/activity";
import { trashOne } from "../../drive/files";
import { uniqueName } from "../../drive/safe";
import { etagAt, etagOf } from "../etag";
import { inLine } from "../edits";
import { sharingState } from "../state";
import { endUpload } from "../uploads";
import { json, no, refusal, type Reply } from "./reply";

/** A new version under way: where it goes, the file it's written to first, and the version it was asked over. */
export interface Update {
  full: string;
  tmp: string;
  asked: string;
  root: string;
  at: string;
  still: () => boolean;
}
/** An upload of the desk: where it goes and who it's for. */
export interface Where {
  drive: string;
  rel: string;
  who: string;
  actor: string;
  dir: string;
  update?: Update;
}

/** Ends upload `id` (`to`) as the new version `u` of a file. */
export async function finishUpdate(id: string, to: Where, u: Update): Promise<Reply> {
  try {
    await endUpload(id); // (Whole, still theirs to change, marked as come from the internet.)
    return await inLine(async () => {
      // (Asked again: what was taken away while this waited for its turn is gone.)
      if (sharingState().paused || !u.still()) throw no(403, "This link may not replace files here.");
      if (etagAt(u.full) !== u.asked) throw no(412, "The file was changed since you read it. Read it again.");
      const old = await trashOne(u.root, u.at);
      // (Never over another file: one that took the name meanwhile keeps it, and this version gets a free one.)
      let full = u.full;
      try {
        try {
          await fsp.link(u.tmp, full);
        } catch (e) {
          // (Its other name, in the trash, goes below.)
          if (
            !["EEXIST", "EPERM", "ENOTSUP", "EXDEV", "EINVAL", "ENOSYS"].includes(
              (e as NodeJS.ErrnoException).code || "",
            )
          )
            throw e;
          if (fs.existsSync(full))
            full = path.join(path.dirname(u.full), uniqueName(path.dirname(u.full), path.basename(u.full)));
          await fsp.rename(u.tmp, full);
        }
      } catch (e) {
        // (It can't be put there, a program holds it or the disk is full: the old one goes back, so there's always one.)
        if (!fs.existsSync(u.full))
          await fsp.rename(old, u.full).catch((x) => console.error("[share]", (x as Error).message));
        throw e;
      }
      const st = fs.statSync(full, { bigint: true });
      const rel = [...u.at.split("/").slice(0, -1), path.basename(full)].join("/");
      recordActivity({ drive: to.drive, rel, who: to.actor, what: "update" });
      return json(
        200,
        { name: path.basename(full), size: Number(st.size), mtime: Number(st.mtimeMs), etag: etagOf(st) },
        to.who,
      );
    });
  } catch (e) {
    return refusal(e, to.who);
  } finally {
    await fsp.rm(u.tmp, { force: true }).catch(() => {});
  }
}
