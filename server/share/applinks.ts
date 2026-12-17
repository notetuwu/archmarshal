// Links for apps: a long-lived, revocable bearer token for ONE folder, for a program (the trip planner) that can't
// carry a guest's HttpOnly cookie. It's sent as `Authorization: Bearer <token>` to the guest routes (desk.ts), which
// take it as a second kind of credential next to the session cookie. Only its SHA-256 is kept, like tokens.ts.
//
//   data/drive-share-applinks.json   [{ id, hash, by, share?, drive?, rel, role?, fid?, label, created, lastUsed }]
//
// Two kinds:
//   A guest's (`by`: their address, `share`: one of their shares, `rel`: a folder inside it). It acts as that address,
//   limited to that folder and what's under it: every request is checked fresh against their shares and overrides
//   (access.ts), so a share taken away or a folder closed to them opens nothing through it either. Removing the share
//   removes its links; removing the address's last share removes all of theirs (store.ts).
//   The owner's (`by`: "", `drive`, `rel`, `role`, `fid`). It acts like a share of that folder with no address: "view",
//   "upload", or "edit" (upload and delete: it may also save new versions of .json files, the old one to the trash),
//   nothing more. It's one of what's shared (the front may read its folder, front.ts), listed in
//   Settings → Sharing, and goes with Stop sharing like the rest.
//
// Whoever holds a link gets what it opens: it's like a password, and revocable.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { writeWhole } from "../files";
import { DATA } from "../store";

const FILE = () => path.join(DATA, "drive-share-applinks.json");
/** The token's form: 32 random bytes as base64url. */
export const APP_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
/** A label at most this long. */
const LABEL_MAX = 80;
/** At most this many links per address (and for the owner). */
export const LINKS_MAX = 50;

export interface AppLink {
  id: string;
  hash: string;
  /** The guest's address, or "" for the owner. */
  by: string;
  /** A guest's: the share it goes through. */
  share?: string;
  /** The owner's: the drive. */
  drive?: string;
  /** A guest's: the folder inside the share; the owner's: the folder inside the drive. */
  rel: string;
  /** What it lets a program do: the owner's one of these; a guest's "view" when they made it to look only, else missing (it
   *  may what they may). */
  role?: "view" | "upload" | "edit";
  /** The folder's number on the disk: another that takes its name isn't what the link opens, like a share's. (A guest's to
   *  their share's own folder goes by the share's.) */
  fid?: string;
  label: string;
  created: number;
  lastUsed: number;
}
/** A link as it's shown: everything but its hash. */
export type AppLinkView = Omit<AppLink, "hash">;

const hash = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
/** The list. One that can't be read opens nothing (and is never written over by a new link: an error). */
function readLinks(strict = false): AppLink[] {
  let raw: string;
  try {
    raw = fs.readFileSync(FILE(), "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    if (strict) throw damaged();
    return [];
  }
  try {
    const s = JSON.parse(raw);
    if (!Array.isArray(s)) throw new Error();
    return s.filter(
      (x): x is AppLink =>
        !!x &&
        typeof x.id === "string" &&
        typeof x.hash === "string" &&
        typeof x.by === "string" &&
        typeof x.rel === "string",
    );
  } catch {
    if (strict) throw damaged();
    return [];
  }
}
const damaged = () =>
  Object.assign(new Error("The list of links for apps is damaged. Settings → Sharing → Stop sharing starts it anew."), {
    status: 409,
  });
const writeLinks = (list: AppLink[]) => writeWhole(FILE(), JSON.stringify(list, null, 2));
export const view = ({ hash: _, ...v }: AppLink): AppLinkView => v;
const cleanLabel = (x: unknown) =>
  String(x ?? "")
    .replace(/[\x00-\x1f\x7f]/g, " ")
    .trim()
    .slice(0, LABEL_MAX);

/** Keeps a new link (its checks are the caller's: desk.ts for a guest's, api.ts for the owner's): the token, once. */
export function addLink(input: Omit<AppLink, "id" | "hash" | "created" | "lastUsed" | "label"> & { label?: unknown }): {
  token: string;
  link: AppLinkView;
} {
  const list = readLinks(true);
  if (list.filter((x) => x.by === input.by).length >= LINKS_MAX)
    throw Object.assign(new Error(`That's ${LINKS_MAX} links for apps already. Revoke one first.`), { status: 409 });
  const token = crypto.randomBytes(32).toString("base64url");
  const link: AppLink = {
    ...input,
    id: `a${crypto.randomBytes(9).toString("base64url")}`,
    hash: hash(token),
    label: cleanLabel(input.label),
    created: Date.now(),
    lastUsed: 0,
  };
  writeLinks([...list, link]);
  return { token, link: view(link) };
}

/** The link a token is (its hash looked up), or null. */
export function linkOf(token: string): AppLink | null {
  if (!APP_TOKEN_RE.test(token)) return null;
  const h = hash(token);
  return readLinks().find((x) => x.hash === h) || null;
}

/** Every link, or an address's ("" the owner's). */
export const listLinks = (by?: string): AppLinkView[] =>
  readLinks()
    .filter((x) => by === undefined || x.by === by)
    .map(view);

const used = new Map<string, number>();
/** When a link was last used (kept at most once a minute each, like touchShare). */
export function touchLink(id: string): void {
  if (Date.now() - (used.get(id) || 0) < 60_000) return;
  used.set(id, Date.now());
  const list = readLinks(),
    hit = list.find((x) => x.id === id);
  if (hit) {
    hit.lastUsed = Date.now();
    writeLinks(list);
  }
}

/** Revokes one link (only one of `by`'s when it's given): false when there's none. */
export function revokeLink(id: string, by?: string): boolean {
  const list = readLinks(true),
    left = list.filter((x) => !(x.id === id && (by === undefined || x.by === by)));
  if (left.length === list.length) return false;
  writeLinks(left);
  return true;
}

/** Forgets links: those through a share, those of an address, or every one. */
export function dropLinks(which: { share?: string; email?: string } | "all"): void {
  if (which === "all") {
    if (fs.existsSync(FILE())) writeLinks([]);
    return;
  }
  const list = readLinks();
  const left = list.filter(
    (x) =>
      !((which.share !== undefined && x.share === which.share) || (which.email !== undefined && x.by === which.email)),
  );
  if (left.length !== list.length) writeLinks(left);
}

/** A folder was renamed or moved in Drive: links to it, and to what's under it, go along (as shares do). A guest's is a path
 *  inside its share (`shares`: as they were before): it changes when the folder lies inside that, not when the share itself
 *  went along; one moved out of the share isn't followed, and opens nothing. */
export function followLinks(
  drive: string,
  from: string,
  to: string,
  fold: (s: string) => string,
  segs: (s: string) => string[],
  shares: { id: string; drive: string; rel: string }[],
): void {
  const a = fold(segs(from).join("/")),
    b = segs(to).join("/");
  if (!a || !b) return;
  const list = readLinks();
  let changed = false;
  for (const x of list) {
    if (x.by) {
      const s = shares.find((y) => y.id === x.share),
        top = s ? segs(s.rel).join("/") : "",
        in_ = top ? `${top}/` : "";
      const full = in_ + x.rel,
        was = fold(full),
        next = b + full.slice(a.length);
      if (
        !s ||
        s.drive !== drive ||
        !x.rel ||
        (was !== a && !was.startsWith(`${a}/`)) ||
        !a.startsWith(fold(in_)) ||
        !fold(next).startsWith(fold(in_))
      )
        continue;
      x.rel = next.slice(in_.length);
      changed = true;
      continue;
    }
    if (x.drive !== drive) continue;
    const rel = segs(x.rel).join("/"),
      f = fold(rel);
    if (f !== a && !f.startsWith(`${a}/`)) continue;
    x.rel = b + rel.slice(a.length);
    changed = true;
  }
  if (changed) writeLinks(list);
}
