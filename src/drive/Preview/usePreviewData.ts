// What the sidebar's preview card shows, read when it comes up on a thing: a folder's first items, a font's face
// loaded from the file, or the server's preview of anything not drawn from the file itself (server/drive/preview/).
import { useEffect, useState } from "react";
import type { DriveEntry, DrivePreview } from "../../../shared/drive";
import { fileUrl, get, q } from "../api";

const ASKED = new Set(["image", "video", "pdf"]); // (drawn from the file itself; the rest is asked of the server)

/** `data`: the server's preview; `kids`: a folder's entries; `face`: a font's loaded name; `broken`: it failed. */
export function usePreviewData(drive: string, rel: string, isDir: boolean, kind: string, font: boolean) {
  const [data, setData] = useState<DrivePreview | null>(null);
  const [listed, setListed] = useState<{ rel: string; entries: DriveEntry[] } | null>(null);
  const [broken, setBroken] = useState(false);
  const [face, setFace] = useState("");

  useEffect(() => {
    setData(null);
    setBroken(false);
    setFace("");
    let live = true;
    if (isDir) {
      get<{ entries: DriveEntry[] }>(`/list${q(drive)}&dir=${encodeURIComponent(rel)}`).then(
        (r) => {
          if (live) setListed({ rel, entries: r.entries });
        },
        () => {
          if (live) setListed({ rel, entries: [] });
        },
      );
    } else if (font) {
      const name = `dvf-${Math.random().toString(36).slice(2)}`;
      new FontFace(name, `url("${fileUrl(drive, rel)}")`).load().then(
        (f) => {
          if (!live) return;
          document.fonts.add(f);
          setFace(name);
        },
        () => {
          if (live) setBroken(true);
        },
      );
    } else if (!ASKED.has(kind)) {
      get<DrivePreview>(`/preview${q(drive)}&path=${encodeURIComponent(rel)}`).then(
        (r) => {
          if (live) setData(r);
        },
        () => {
          if (live) setData({ kind: "none" });
        },
      );
    }
    return () => {
      live = false;
    };
  }, [drive, rel, isDir, kind, font]);
  // (Only this folder's own list: another's, still there while this one is read, isn't drawn under this name.)
  const kids = listed && listed.rel === rel ? listed.entries : null;
  return { data, kids, broken, setBroken, face };
}
