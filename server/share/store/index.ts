// The shares themselves and the overrides over them, kept in data/drive-shares.json (the Archmarshal data folder,
// like server/store/ and the drive's own store) as { shares, overrides }. Every read goes to the file: a share
// that was removed must fail on the very next request, so nothing here is cached in memory. A share names a drive by
// its id (server/drive/store.ts's drive.json, read fresh too) and the path of a folder or a file inside it; the path
// itself is resolved through server/drive/safe.ts, so a share can never name a path outside its drive.
// The parts: file.ts (the file), read.ts (reading it), shares.ts and overrides.ts (changing it), target.ts and never.ts
// (what a share is about, and what never is), ids.ts and override-at.ts (which override holds where).
export { cleanEmail, EMAIL_RE, sharesDamaged, driveRoot } from "./file";
export { holdsDrive, neverShared, neverSharedIn } from "./never";
export { covers, containedIn, shareFolder, shareTarget, shareableFolder } from "./target";
export { listShares, shareOf, sharesWithEmail, listOverrides, overridesOf } from "./read";
export {
  createShare,
  setShareAccess,
  setShareRole,
  removeShare,
  removeAllShares,
  followMove,
  touchShare,
} from "./shares";
export { fidOf, newSeen, type Seen } from "./ids";
export { grants, overrideAt, closedAbove } from "./override-at";
export { setOverride, removeOverride } from "./overrides";
