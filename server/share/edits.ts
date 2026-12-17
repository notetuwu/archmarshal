// What a guest may change in a folder shared with them, when the share (or an override) grants it: delete (into the
// drive's trash, which no guest sees), rename, move inside the share, and make folders (shared/drive-share.ts's
// GuestPower). Asked through the desk (desk/), so it all runs in Archmarshal's own process; the front that answers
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
import fsp from "node:fs/promises";
import path from "node:path";
import { recordActivity, recordAll } from "../drive/activity";
import { trash } from "../drive/files";
import { segments } from "../drive/safe";
import type { GuestPower, ShareRecord } from "../../shared/drive-share";
import { folderIn, guestNow, mayDo, WHOLE_MAX, type Guest, type Place } from "./access";
import { count, take } from "./limits";
import { sharingState } from "./state";
import { followMove } from "./store";
import { refusedFolder } from "./upload-names";
import { countFolder } from "./uploads";
import { changed, fold, join, named, no, put, refusal, spot, thing } from "./edit-steps";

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
