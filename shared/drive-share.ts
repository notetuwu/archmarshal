// Sharing Drive folders with other people over the internet (server/share/): what the server, the person's own page
// and the guest's page agree on.
//
// A share is one folder of one drive (or one file), open to one email address. "view" reads the folder; "upload"
// reads and adds files (never in another's place). Apart from that, `may` grants a folder share's guest more, each on
// its own and none by default: "delete" (into the drive's trash), "rename", "move" (inside the share) and "mkdir" (new
// folders). Nothing ever takes the place of a file that's there. A share's rel names a folder or a file inside the
// drive; a file share gives its view of that one file (never an upload, never more).
//
// An override is one path of one drive, one email address, and what it does to that path and everything under it:
// "view" or "upload", with its own `may`, replace what the shares would give there; "none" removes access. The nearest
// one above a path holds for it, but "none" closes everything below: nothing under it can be opened again. It never
// grants access on its own — a path is served only where a share covers it too.

/** What a guest may do with the shared folder. */
export type ShareRole = "view" | "upload";
/** What a share or an override may grant besides its role. */
export type GuestPower = "delete" | "rename" | "move" | "mkdir";
export const GUEST_POWERS: readonly GuestPower[] = ["delete", "rename", "move", "mkdir"];
/** The powers of a list as kept: only known ones, each once, in GUEST_POWERS' order. */
export const cleanPowers = (x: unknown): GuestPower[] =>
  Array.isArray(x) ? GUEST_POWERS.filter((p) => x.includes(p)) : [];
/** One share: a folder or a file (a drive id and the path inside it), the email it's shared with, and what they may do. */
// (`fid`: which folder on the disk was shared, so another one that takes its name later isn't; `file`: it was a file that
// was shared, so a folder that takes its name later isn't; server/share/store.ts. `may`: missing on shares made before
// 2026-12-16, which grants nothing more.)
export interface ShareRecord {
  id: string;
  drive: string;
  rel: string;
  email: string;
  role: ShareRole;
  may?: GuestPower[];
  created: number;
  lastSeen: number;
  fid?: string;
  file?: true;
}
/** What an override does at its path: "view" or "upload" replace the shares' union there, "none" removes access. */
export type OverrideRole = "view" | "upload" | "none";
/** One override: a path (a drive id and the path inside it), the email it's for, and what it does there. */
// (`fid`: which folder or file on the disk it was set on, so it stays with it when it's renamed or moved outside
// Archmarshal; `born`, `sole` and `was`: a file's creation time, whether no other in its folder has the same, and the numbers it had before a program saved it anew;
// server/share/store.ts.)
export interface OverrideRecord {
  id: string;
  drive: string;
  rel: string;
  email: string;
  role: OverrideRole;
  may?: GuestPower[];
  fid?: string;
  born?: string;
  sole?: boolean;
  was?: string[];
}
/** The share server's routes a guest's changes come by, each with a small JSON body (server/share/edits.ts). */
export const GUEST_EDIT_ROUTES: readonly string[] = [
  "/api/drive/delete",
  "/api/drive/rename",
  "/api/drive/move",
  "/api/drive/mkdir",
];
/** What a guest may do in one folder, as its listing says (the guest page shows its buttons by it). */
export interface GuestMay {
  upload: boolean;
  delete: boolean;
  rename: boolean;
  move: boolean;
  mkdir: boolean;
}
/** An email the share server wants sent (an invite link, a sign-in code). The mail setup (Gmail) delivers it; the
 *  share server itself never sends anything. */
export interface ShareMail {
  to: string;
  subject: string;
  text: string;
}
/** The hook the mail piece wires in: delivers one email, or nothing (the invite/code is still issued). */
export type SendMail = (mail: ShareMail) => void | Promise<void>;
