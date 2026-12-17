// The addresses invites have gone to, kept apart from the shares (data/drive-share-known.json): a share's record
// dies when it's removed, but an address an invite was issued for stays on the list, most recent first, so the
// dialog can offer the addresses Archmarshal has written to before. Only the address and when it was last invited
// are kept — never a token (server/share/tokens.ts keeps those hashes alone).
import fs from "node:fs";
import path from "node:path";
import { writeWhole } from "../files";
import { DATA } from "../store";
import { cleanEmail } from "./store";

const FILE = () => path.join(DATA, "drive-share-known.json");

export interface KnownEmail {
  email: string;
  invited: number;
}

function read(): KnownEmail[] {
  try {
    const s = JSON.parse(fs.readFileSync(FILE(), "utf8"));
    return Array.isArray(s)
      ? s.filter((x): x is KnownEmail => !!x && typeof x.email === "string" && typeof x.invited === "number")
      : [];
  } catch {
    return [];
  }
}
function write(list: KnownEmail[]) {
  writeWhole(FILE(), JSON.stringify(list, null, 2));
}

/** Every address an invite was issued for, most recent first. */
export const listKnown = (): KnownEmail[] => read().sort((a, b) => b.invited - a.invited);

/** Notes an address as invited (as one invite is issued): its last invite is now, and the list stays one address
 *  per entry, most recent first. The address is kept the way shares keep it: trimmed and lower-cased. */
export function rememberKnown(email: unknown) {
  const e = cleanEmail(email);
  if (!e) return;
  const now = Date.now();
  const list = read().filter((x) => x.email !== e);
  list.unshift({ email: e, invited: now });
  write(list);
}
