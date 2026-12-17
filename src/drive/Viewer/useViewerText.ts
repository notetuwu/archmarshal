// The text a viewer shows: read from the file when a text comes up (at most 2 MB of it), or that it can't be read.
import { useEffect, useState } from "react";
import { fileUrl } from "../api";
import type { ViewItem } from "./types";

/** The text of `item` (null while it's read, or when it isn't a text) and whether it couldn't be read; a new item
 *  also ends editing (`stopEditing`). */
export function useViewerText(drive: string, item: ViewItem | undefined, stopEditing: () => void) {
  const [text, setText] = useState<string | null>(null),
    [bad, setBad] = useState(false);
  useEffect(() => {
    stopEditing();
    if (item?.kind !== "text") return setText(null);
    let live = true;
    setText(null);
    setBad(false);
    fetch(fileUrl(drive, item.path))
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error())))
      .then(
        (x) => {
          if (live) setText(x.slice(0, 2_000_000));
        },
        () => {
          if (live) {
            setBad(true);
            setText("");
          }
        },
      );
    return () => {
      live = false;
    };
  }, [item?.path, item?.kind, drive]); // eslint-disable-line react-hooks/exhaustive-deps
  return { text, setText, bad };
}
