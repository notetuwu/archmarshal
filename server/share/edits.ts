// What a guest may change in a folder shared with them, when the share (or an override) grants it: delete (into the
// drive's trash, which no guest sees), rename, move inside the share, and make folders (shared/drive-share.ts's
// GuestPower). Asked through the desk (desk.ts), so it all runs in Archmarshal's own process; the front that answers
// the internet writes nothing.
//
// Every path goes through access.ts's placeIn, as everywhere else. And:
//   - the power is checked at each thing changed, at the folder it lies in (a right on a folder is one on what's in it, not
//     on the folder itself), and for a folder at everything in it (access.ts's mayWhole), so nothing kept from the guest
//     goes along with it;
//   - the share's own folder is never deleted, renamed or moved, nor one that is a drive of the owner's or holds one;
//   - nothing in a dot folder or node_modules is changed (upload-names.ts's refusedFolder), and a new name goes through
//     the same rules an upload's does (no renaming a .txt to a .exe);
//   - moving gives no right: not into a folder where they may delete or rename, from one where they may not;
//   - nothing ever takes the place of what's there: a taken name is refused, checked atomically for files;
//   - one change at a time for all guests together, and a limit per guest. Who asks is looked up anew when their turn
//     comes: what was taken away while they waited is gone.
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { recordActivity, recordAll } from "../drive/activity";
import { trash } from "../drive/files";
import { PathError, segments } from "../drive/safe";
import type { GuestPower, ShareRecord } from "../../shared/drive-share";
import { folderIn, guestNow, mayDo, mayWhole, placeIn, WHOLE_MAX, type Budget, type Guest, type Place } from "./access";
import { count, take } from "./limits";
import { sharingState } from "./state";
import { followMove, holdsDrive } from "./store";
import { refusedFolder, refusedFolderName, refusedName } from "./upload-names";
import { countFolder } from "./uploads";

const no = (status: number, message: string) => Object.assign(new Error(message), { status });
/** At most this many things at once. */
export const EDIT_ITEMS_MAX = 200;
/** Changes a guest may make in a minute. */
export const EDITS_PER_MINUTE = 120;

let line: Promise<unknown> = Promise.resolve();
/** One change at a time (a check and what it checked can't be told apart by another change in between). */
export function inLine<T>(f: () => Promise<T>): Promise<T> {
  const run = line.then(f);
  line = run.catch(() => {});
  return run;
}

const fold = (s: string) => (process.platform === "win32" ? s.toLowerCase() : s);
const join = (a: string, b: string) => (a ? `${a}/${b}` : b);
/** The shared folder's sharing went along (followMove); the front may need to read elsewhere now. */
const changed = () => {
  void import("./server").then((m) => m.sharesChanged()).catch(() => {});
};
const named = (x: unknown): string => {
  const s = String(x ?? "").trim(),
    parts = segments(s);
  if (parts.length !== 1) throw new PathError("A plain name, not a path.");
  return parts[0];
};

/** A thing the guest asked to change, by its path in the share: there, not the share's own folder, not in a folder no
 *  guest changes, and theirs to change with this power (all of it, for a folder). */
async function thing(
  g: Guest,
  s: ShareRecord,
  power: GuestPower,
  rel: string,
  budget: Budget = { left: WHOLE_MAX },
): Promise<Place & { dir: boolean }> {
  const at = placeIn(g, s, rel);
  if (at.file || !at.rel || !at.inside) throw no(403, "The shared folder itself can't be changed from here.");
  const st = await fsp.lstat(at.full).catch(() => null);
  if (!st || st.isSymbolicLink()) throw no(404, "That isn't there.");
  if (refusedFolder(at.inside.split("/").slice(0, -1).join("/")))
    throw no(403, "Nothing in this folder can be changed from here.");
  // (And in the folder it lies in: a share or an override that grants this on a folder is about what's in it. The folder
  // itself is the one above's, where the guest may only look.)
  if (
    !mayDo(g, power, s.drive, at.root, at.at) ||
    !mayDo(g, power, s.drive, at.root, at.at.split("/").slice(0, -1).join("/"))
  )
    throw no(403, refusal(power));
  if (st.isDirectory() && holdsDrive(at.full)) throw no(403, "That folder can't be changed from here. Ask the owner.");
  if (st.isDirectory()) await mayWhole(g, s, power, at, budget);
  return { ...at, dir: st.isDirectory() };
}
const refusal = (p: GuestPower) =>
  ({
    delete: "You may not delete here.",
    rename: "You may not rename here.",
    move: "You may not move things here.",
    mkdir: "You may not make folders here.",
  })[p];
/** Where a thing would be under a new name: a name it may have, kept from no one, and free. */
function spot(g: Guest, s: ShareRecord, dirRel: string, name: string, dir: boolean): Place {
  // (The same names an upload is refused under: a file renamed is a file added under that name.)
  if (dir) {
    const why = refusedFolderName(name);
    if (why) throw no(403, why);
  } else if (refusedName(name))
    throw no(
      403,
      "A file can't be given that name here: programs, code, names starting with a dot and names that hide what a file is aren't allowed.",
    );
  let at: Place;
  try {
    at = placeIn(g, s, join(dirRel, name));
  } catch {
    throw no(403, "That name can't be used here.");
  }
  if (fs.existsSync(at.full)) throw no(409, `There already is a "${name}" there.`);
  return at;
}

/** Moves a file or folder to a free place: never over what's there. A file by a hard link (refused at once when the
 *  name is taken) and then its old name away; a folder, or a file on a disk without links, by a rename after the check
 *  (inLine keeps other guests out meanwhile). */
async function put(from: string, to: string, dir: boolean): Promise<void> {
  if (!dir) {
    try {
      await fsp.link(from, to);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === "EEXIST") throw no(409, "That name is taken.");
      if (code !== "EPERM" && code !== "ENOTSUP" && code !== "EXDEV" && code !== "EINVAL" && code !== "ENOSYS") throw e;
      if (fs.existsSync(to)) throw no(409, "That name is taken.");
      await fsp.rename(from, to);
      return;
    }
    await fsp.unlink(from).catch(async (e) => {
      await fsp.unlink(to).catch(() => {});
      throw e;
    });
    return;
  }
  if (fs.existsSync(to)) throw no(409, "That name is taken.");
  await fsp.rename(from, to);
}

/** Whether a guest may ask for this change at all, before what they'd send is read (the desk asks this first, and the
 *  front reads the body only after): not over their limit, not in a file share, and granted it somewhere in this drive.
 *  An error saying why not. Where exactly they may is guestEdit's to check. */
export function editAsked(g: Guest, s: ShareRecord, route: string): GuestPower {
  if (count(`edit:${g.email}`, 60_000) >= EDITS_PER_MINUTE)
    throw no(429, "That's a lot of changes at once. Wait a minute.");
  if (s.file) throw no(403, "A shared file can only be looked at.");
  // (A guest granted this nowhere is refused as every guest was before powers.)
  const power = (
    { "/delete": "delete", "/rename": "rename", "/move": "move", "/mkdir": "mkdir" } as Record<string, GuestPower>
  )[route];
  if (!power || ![...g.shares.filter((x) => x.drive === s.drive), ...g.overrides].some((x) => x.may?.includes(power)))
    throw no(403, power ? refusal(power) : "Guests can't change the folder.");
  return power;
}

/** The guest's change, as the desk hands it over (`route`: /delete, /rename, /move, /mkdir; `body`: what they sent). */
export function guestEdit(asking: Guest, share: ShareRecord, route: string, body: any): Promise<unknown> {
  const { email } = asking;
  try {
    editAsked(asking, share, route);
  } catch (e) {
    return Promise.reject(e);
  }
  if (!take(`edit:${email}`, EDITS_PER_MINUTE, 60_000))
    return Promise.reject(no(429, "That's a lot of changes at once. Wait a minute."));
  const who = `guest:${email}`;
  const list = (x: unknown): string[] => {
    if (!Array.isArray(x) || !x.length) throw no(400, "Say what.");
    if (x.length > EDIT_ITEMS_MAX) throw no(400, `At most ${EDIT_ITEMS_MAX} at once.`);
    return x.map((v) => String(v ?? ""));
  };
  return inLine(async () => {
    if (sharingState().paused) throw no(503, "Sharing is paused right now.");
    const g = guestNow(email),
      s = g.shares.find((x) => x.id === share.id);
    if (!s) throw no(404, "That isn't shared with you.");
    if (route === "/delete") {
      const items = list(body?.items),
        all: Place[] = [],
        budget = { left: WHOLE_MAX };
      for (const rel of items) all.push(await thing(g, s, "delete", rel, budget)); // (All checked before anything goes.)
      // (The same thing twice, or a thing and what's in it: once, the outermost — not half done and then an error.)
      const keys = all.map((x) => fold(x.at));
      const outer = all.filter((_, i) => !keys.some((k, j) => (k === keys[i] ? j < i : keys[i].startsWith(`${k}/`))));
      const gone: Place[] = [];
      try {
        for (const at of outer) {
          await trash(at.root, [at.at]);
          gone.push(at);
        }
      } finally {
        recordAll(gone.map((at) => ({ drive: s.drive, rel: at.at, who, what: "delete" })));
      }
      return { moved: items };
    }
    if (route === "/rename") {
      const dirRel = segments(body?.dir).join("/"),
        from = named(body?.from),
        to = named(body?.to);
      const src = await thing(g, s, "rename", join(dirRel, from));
      const dest = spot(g, s, dirRel, to, src.dir);
      await put(src.full, dest.full, src.dir);
      followMove(s.drive, src.at, dest.at);
      changed();
      recordActivity({ drive: s.drive, rel: dest.at, who, what: "rename", detail: from });
      return { name: to };
    }
    if (route === "/move") {
      const fromRel = segments(body?.from).join("/"),
        items = list(body?.items).map(named);
      const into = folderIn(g, s, String(body?.to ?? ""));
      if (into.file) throw no(400, "That isn't a folder.");
      if (refusedFolder(into.inside)) throw no(403, "Nothing can be moved into this folder.");
      if (!mayDo(g, "move", s.drive, into.root, into.at)) throw no(403, refusal("move"));
      const plan: { src: Place & { dir: boolean }; dest: Place; name: string }[] = [],
        budget = { left: WHOLE_MAX };
      for (const name of items) {
        if (plan.some((x) => fold(x.name) === fold(name))) continue; // (the same one twice: once)
        const src = await thing(g, s, "move", join(fromRel, name), budget),
          a = fold(src.at),
          b = fold(into.at);
        if (b === a || b.startsWith(`${a}/`)) throw no(400, `"${name}" can't go into itself.`);
        if (fold(path.posix.dirname(src.at)) === b || (!b && !src.at.includes("/")))
          throw no(400, `"${name}" is already in that folder.`);
        // (Moving gives no right: what they may not delete or rename where it is, they may not where it goes.)
        if (
          (["delete", "rename"] as const).some(
            (p) =>
              mayDo(g, p, s.drive, into.root, into.at) &&
              !(
                mayDo(g, p, s.drive, src.root, src.at) &&
                mayDo(g, p, s.drive, src.root, src.at.split("/").slice(0, -1).join("/"))
              ),
          )
        )
          throw no(403, `"${name}" can't be moved there: you may do more in that folder than where it is now.`);
        plan.push({ src, dest: spot(g, s, into.rel, name, src.dir), name });
      }
      const went: Place[] = [];
      try {
        for (const { src, dest } of plan) {
          await put(src.full, dest.full, src.dir);
          went.push(dest);
          followMove(s.drive, src.at, dest.at);
        }
      } finally {
        recordAll(went.map((dest) => ({ drive: s.drive, rel: dest.at, who, what: "move", detail: fromRel })));
        changed();
      }
      return { moved: items };
    }
    if (route === "/mkdir") {
      const dirRel = segments(body?.dir).join("/"),
        name = named(body?.name);
      const parent = folderIn(g, s, dirRel);
      if (parent.file) throw no(400, "That isn't a folder.");
      if (refusedFolder(parent.inside)) throw no(403, "Folders can't be made in this folder.");
      if (!mayDo(g, "mkdir", s.drive, parent.root, parent.at)) throw no(403, refusal("mkdir"));
      const at = spot(g, s, dirRel, name, true);
      countFolder(email);
      try {
        await fsp.mkdir(at.full);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "EEXIST") throw no(409, `There already is a "${name}" there.`);
        throw e;
      }
      recordActivity({ drive: s.drive, rel: at.at, who, what: "mkdir" });
      return { name };
    }
    throw no(403, "Guests can't change the folder.");
  });
}
