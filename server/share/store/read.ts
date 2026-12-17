// The shares and overrides as the rest of the server reads them: fresh from the file, with folders made before
// they had a number given theirs.
import { resolve } from "../../drive/safe";
import { cleanEmail, driveRoot, readAll, writeAll, type Store } from "./file";
import { fidOf, followSaved } from "./ids";
import { targetOf } from "./target";
import type { OverrideRecord, ShareRecord } from "../../../shared/drive-share";
export const listShares = (): ShareRecord[] => numbered(readAll()).shares;
export const shareOf = (id: string): ShareRecord | null => listShares().find((x) => x.id === id) || null;
export const sharesWithEmail = (email: unknown): ShareRecord[] => {
  const e = cleanEmail(email);
  return listShares().filter((x) => x.email === e);
};

/** Gives overrides and shares of folders made before they had a number theirs, while their path still leads there.
 *  With `follow`, files programs saved anew are followed as well (a look at every one: not for each guest request). */
function numbered(store: Store, follow = false): Store {
  let changed = false;
  for (const o of store.overrides) {
    if ((follow || !o.fid) && followSaved(o)) changed = true;
    if (o.fid) continue;
    let fid = "";
    try {
      fid = fidOf(resolve(driveRoot(o.drive), o.rel));
    } catch {
      /* the drive or the path is gone */
    }
    if (fid) {
      o.fid = fid;
      changed = true;
    }
  }
  for (const s of store.shares) {
    if (s.fid || s.file) continue;
    try {
      const t = targetOf(s.drive, s.rel),
        fid = t.dir ? fidOf(t.full) : "";
      if (fid) {
        s.fid = fid;
        changed = true;
      } else if (!t.dir) {
        s.file = true;
        changed = true;
      }
    } catch {
      /* the same */
    }
  }
  if (changed) writeAll(store);
  return store;
}

/** Every override, as the shares' own list answers them, files saved anew followed (the share server asks every few
 *  seconds, server.ts). */
export const listOverrides = (): OverrideRecord[] => numbered(readAll(), true).overrides;

/** The overrides one address has (read fresh, like the shares: an override taken away is gone on the next request). */
export const overridesOf = (email: unknown): OverrideRecord[] => {
  const e = cleanEmail(email);
  return numbered(readAll()).overrides.filter((x) => x.email === e);
};
