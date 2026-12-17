// What the file list reads: the folder's entries (with what a guest may do there, which the listing says), and the
// colours its folders wear. Read again when the place, the search or the files changed.
import { useEffect, useState } from "react";
import type { DriveEntry } from "../../../shared/drive";
import type { GuestMay } from "../../../shared/drive-share";
import { folderColoursGet, get, q as onDrive } from "../api";
import { useDrive } from "../context";
import { GUEST } from "../guest";

/** `find`: the search typed (nothing: the folder's own entries). */
export function useListing(find: string) {
  const { sel, version, toast, setCanUpload } = useDrive();
  const fail = (e: unknown) => toast((e as Error).message, true);
  const [entries, setEntries] = useState<DriveEntry[] | null>(null);
  // What may be changed in the folder on screen: everything for the owner; for a guest, what the share grants there
  // (its listing says; the share server checks each change again).
  const [guestMay, setGuestMay] = useState<GuestMay | null>(null);
  // The colours folders wear (server/drive/folder-colours.ts): { rel: "#rrggbb" }, read again when files changed.
  const [colours, setColours] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!sel.drive) return;
    let live = true;
    get<{ entries: DriveEntry[]; upload?: boolean; may?: GuestMay }>(
      `/list${onDrive(sel.drive)}${sel.rel ? `&dir=${encodeURIComponent(sel.rel)}` : ""}${find ? `&q=${encodeURIComponent(find)}` : ""}`,
    ).then(
      (r) => {
        if (live) {
          setEntries(r.entries);
          if (GUEST) {
            setCanUpload(!!r.upload);
            setGuestMay(r.may || null);
          }
        }
      },
      (e) => {
        if (live) {
          setEntries([]);
          fail(e);
        }
      },
    );
    return () => {
      live = false;
    };
  }, [sel.drive, sel.rel, find, version]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!sel.drive) return;
    let live = true;
    folderColoursGet(sel.drive).then(
      (r) => {
        if (live) setColours(r.colours);
      },
      () => {
        /* the colours are a nicety: none is fine */
      },
    );
    return () => {
      live = false;
    };
  }, [sel.drive, version]);
  return { entries, guestMay, colours, setColours };
}
