// What the front asks the desk (Ask), what the desk answers (Reply), the desk itself (Desk), and the replies and
// refusals every part builds.
import { PathError } from "../../drive/safe";
import type { GuestMay } from "../../../shared/drive-share";
/** A visitor's request, as the front hands it over. `address`: path and query. `code`: what they typed (asked for).
 *  `body`: the JSON they sent, for the changes (GUEST_EDIT_ROUTES). */
export interface Ask {
  method: string;
  address: string;
  cookie: string;
  client: string;
  code?: string;
  body?: unknown;
  /** A link for apps' token (applinks.ts), from `Authorization: Bearer`; "" for a header that isn't one. When it's there,
   *  the cookies are never looked at: the two are never mixed. */
  bearer?: string;
  /** PUT /api/drive/file's If-Match: the version a program changed (etag.ts). */
  ifMatch?: string;
}
/** What the front answers with: this JSON; a file it may read; its preview; these bytes; a folder's list (what kept()
 *  leaves of it); or nothing yet, the code they typed is wanted, or (`body`) what a change they may ask for is about. */
export type Reply =
  | { do: "json"; status: number; body: unknown; cookies?: string[]; who?: string | null }
  | { do: "file"; full: string; download: boolean; who: string }
  | { do: "preview"; full: string; who: string }
  | { do: "bytes"; bytes: Uint8Array; type: string; keep: number; who: string }
  | {
      do: "list";
      folder: string;
      rel: string;
      q: string;
      folders: boolean;
      upload: boolean;
      may: GuestMay;
      who: string;
      etags?: boolean;
    }
  | { do: "code" }
  | { do: "body"; who: string };
export interface Desk {
  ask(a: Ask): Promise<Reply>;
  /** Which of a folder's entries the visitor may know of (`a`: the request the list is for). */
  kept(a: Ask, entries: { name: string; dir: boolean }[]): Promise<number[]>;
  /** An upload: begun (its id, or the refusal), piece by piece, and ended or dropped. */
  begin(a: Ask, length: string | undefined): Promise<{ id: string; who: string } | { refused: Reply }>;
  piece(id: string, bytes: Uint8Array): Promise<void>;
  end(id: string): Promise<Reply>;
  drop(id: string): Promise<void>;
  log(who: string | null, method: string, address: string, status: number): void;
  /** The public address, for the Origin check ("" when there's none). */
  base(): string;
}

export const no = (status: number, message: string) => Object.assign(new Error(message), { status });
export const json = (status: number, body: unknown, who: string | null = null, cookies?: string[]): Reply => ({
  do: "json",
  status,
  body,
  who,
  ...(cookies ? { cookies } : {}),
});
/** (Only what was written for a guest to read is said: anything else could name this computer's folders.) */
export function refusal(e: unknown, who: string | null = null): Reply {
  if ((e as { damaged?: true }).damaged)
    return json(503, { error: "Nothing can be opened right now. Try again later." }, who);
  const status = e instanceof PathError ? 400 : (e as { status?: number }).status || 500;
  if (status === 500) console.error("[share]", e);
  return json(status, { error: status === 500 ? "Something went wrong." : (e as Error).message }, who);
}
