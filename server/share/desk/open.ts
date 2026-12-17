// The desk itself, for one front (its process): its questions, the lists it keeps back from, and its uploads.
import crypto from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";
import { recordActivity } from "../../drive/activity";
import { TRASH } from "../../drive/files";
import { resolveDir } from "../../drive/safe";
import { folderIn, inLink, kept } from "../access";
import { askedEtag, etagAt } from "../etag";
import { logAccess } from "../log";
import { baseFor } from "../mail";
import { addToUpload, beginUpload, dropUpload, dropUploads, endUpload } from "../uploads";
import { json, no, refusal, type Desk } from "./reply";
import { pick, UPDATE_MAX, urlOf, visitorOf } from "./visitor";
import { answer } from "./answer";
import { updateTo, uploadTo } from "./targets";
import { finishUpdate, type Where } from "./replace";
/** The desk itself, for one front (its process): its uploads end with it (gone). */
export function openDesk(): Desk & { gone(): Promise<void> } {
  const from = {},
    where = new Map<string, Where>();
  return {
    async ask(a) {
      let who: string | null = null;
      try {
        return await answer(a, urlOf(a), (x) => {
          who = x;
        });
      } catch (e) {
        return refusal(e, who);
      }
    },
    async kept(a, entries) {
      const url = urlOf(a),
        { g, app } = visitorOf(a),
        s = g && pick(g, app, url);
      if (!g || !s) throw no(404, "That isn't shared with you.");
      return kept(
        g,
        s,
        folderIn(g, s, app ? inLink(app, url.searchParams.get("dir")) : url.searchParams.get("dir") || ""),
        entries,
      );
    },
    async begin(a, length) {
      let who: string | null = null;
      try {
        if (a.method === "PUT") {
          // A new version of a file: written beside the drive's trash (which no guest sees, on the same disk), then put in
          // the old one's place at the end, the old one going to the trash. Refused unless it's the version they read.
          const to = updateTo(a, true);
          who = to.who;
          const asked = askedEtag(a.ifMatch);
          if (!asked) throw no(428, "Say which version you changed (If-Match).");
          if (etagAt(to.at.full) !== asked) throw no(412, "The file was changed since you read it. Read it again.");
          const bin = path.join(resolveDir(to.at.root, ""), TRASH);
          await fsp.mkdir(bin, { recursive: true });
          const tmp = path.join(bin, `.saving-${crypto.randomUUID()}.json`);
          const still = () => {
            try {
              return updateTo(a).at.full === to.at.full;
            } catch {
              return false;
            }
          };
          const id = await beginUpload(path.dirname(to.at.full), to.name, length, to.quota, still, from, {
            into: tmp,
            max: UPDATE_MAX,
          });
          where.set(id, {
            drive: to.s.drive,
            rel: to.at.at,
            who,
            actor: to.actor,
            dir: path.dirname(to.at.full),
            update: { full: to.at.full, tmp, asked, root: to.at.root, at: to.at.at, still },
          });
          return { id, who };
        }
        const to = uploadTo(a, true);
        who = to.who;
        const still = () => {
          try {
            return uploadTo(a).at.full === to.at.full;
          } catch {
            return false;
          }
        };
        const id = await beginUpload(to.at.full, to.name, length, to.quota, still, from);
        where.set(id, { drive: to.s.drive, rel: to.at.at, who, actor: to.actor, dir: to.at.full });
        return { id, who };
      } catch (e) {
        return { refused: refusal(e, who ?? (e as { who?: string }).who ?? null) };
      }
    },
    // (Only its own uploads: the ids of another front's mean nothing here.)
    async piece(id, bytes) {
      if (!where.has(id)) throw no(400, "The upload stopped half-way.");
      await addToUpload(id, bytes);
    },
    async end(id) {
      const to = where.get(id);
      where.delete(id);
      if (!to) return refusal(no(400, "The upload stopped half-way."));
      if (to.update) return finishUpdate(id, to, to.update);
      try {
        const out = await endUpload(id);
        recordActivity({
          drive: to.drive,
          rel: to.rel ? `${to.rel}/${out.name}` : out.name,
          who: to.actor,
          what: "upload",
        });
        return json(200, { ...out, etag: etagAt(path.join(to.dir, out.name)) }, to.who);
      } catch (e) {
        return refusal(e, to.who);
      }
    },
    async drop(id) {
      if (where.delete(id)) await dropUpload(id);
    },
    log(who, method, address, status) {
      try {
        logAccess(who, method, new URL(address, "http://share"), status);
      } catch {
        /* the log never breaks a request */
      }
    },
    base: baseFor,
    gone: () => {
      where.clear();
      return dropUploads(from);
    },
  };
}
