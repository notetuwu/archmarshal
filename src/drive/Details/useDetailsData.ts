// What the sidebar (Details.tsx) reads about the thing it shows: who has access, its activity and when it was last
// opened, a folder's counts, and — for the folder on screen, which has no entry of its own — its entry from its
// parent's listing. Each read again when files changed (`version`).
import { useEffect, useState } from "react";
import type { DriveActivityEvent, DriveEntry } from "../../../shared/drive";
import { activityGet, get, q, shareCovering, type ShareView } from "../api";
import { GUEST } from "../guest";
import type { DetailsInfo } from "./types";

/** `below`: a folder's activity covers everything under it (false: the folder alone). */
export function useDetailsData(drive: string, info: DetailsInfo, isDir: boolean, below: boolean, version: number) {
  const rel = info.rel;
  const name = info.entry?.name || info.name;
  const where = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "";
  const [counts, setCounts] = useState<{ dirs: number; files: number } | null>(null);
  const [bgEntry, setBgEntry] = useState<DriveEntry | null>(null);
  const [acts, setActs] = useState<DriveActivityEvent[] | null>(null);
  const [lastOpened, setLastOpened] = useState(0);
  const [people, setPeople] = useState<ShareView[] | null>(null);

  // Who has access (the shares of it and of the folders above that reach it; one removed here doesn't count).
  useEffect(() => {
    if (GUEST) return;
    let live = true;
    setPeople(null);
    shareCovering(drive, rel).then(
      (r) => {
        if (live) setPeople(r.shares.filter((s) => (s.effective || s.role) !== "none"));
      },
      () => {
        if (live) setPeople([]);
      },
    );
    return () => {
      live = false;
    };
  }, [drive, rel, version]);

  // The activity and when the thing was last opened (the folder's list follows the scope switch).
  useEffect(() => {
    let live = true;
    activityGet(drive, rel, isDir && below).then(
      (r) => {
        if (live) {
          setActs(r.events);
          setLastOpened(r.lastOpened);
        }
      },
      () => {
        if (live) {
          setActs([]);
          setLastOpened(0);
        }
      },
    );
    return () => {
      live = false;
    };
  }, [drive, rel, isDir, below, version]);

  // A folder's counts (what it holds), as the file list's folder rows say.
  useEffect(() => {
    if (!isDir) {
      setCounts(null);
      return;
    }
    let live = true;
    get<{ entries: DriveEntry[] }>(`/list${q(drive)}&dir=${encodeURIComponent(rel)}`).then(
      (r) => {
        if (live)
          setCounts({ dirs: r.entries.filter((e) => e.dir).length, files: r.entries.filter((e) => !e.dir).length });
      },
      () => {
        /* the panel just says … */
      },
    );
    return () => {
      live = false;
    };
  }, [drive, rel, isDir, version]);

  // The folder on screen with no entry of its own: its dates from its parent's listing (the drive's top has none).
  useEffect(() => {
    if (info.entry || !rel) {
      setBgEntry(null);
      return;
    }
    let live = true;
    get<{ entries: DriveEntry[] }>(`/list${q(drive)}&dir=${encodeURIComponent(where)}`).then(
      (r) => {
        if (live) setBgEntry(r.entries.find((e) => e.name === name) || null);
      },
      () => {
        if (live) setBgEntry(null);
      },
    );
    return () => {
      live = false;
    };
  }, [drive, rel, where, name, info.entry, version]);
  return { counts, bgEntry, acts, lastOpened, people, where };
}
