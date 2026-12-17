// Small helpers of the panel: a value that changes at most every so often, and saving a download.
import { useEffect, useRef, useState } from "react";

/** A value that changes at most every `ms` (0: at once). The preview of a page that is still being written isn't
 *  loaded again with every piece. */
export function useSlowly<T>(value: T, ms: number) {
  const [slow, setSlow] = useState(value);
  const last = useRef(0);
  useEffect(() => {
    const timer = window.setTimeout(
      () => {
        last.current = Date.now();
        setSlow(value);
      },
      ms ? Math.max(0, last.current + ms - Date.now()) : 0,
    );
    return () => window.clearTimeout(timer);
  }, [value, ms]);
  return ms ? slow : value;
}

export function save(what: Blob, name: string) {
  const url = URL.createObjectURL(what),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
