// The links for apps a dialog lists (AppLinkDialog.tsx), read again after one was made or revoked: the owner's to
// one folder, with whether links reach other people now; a guest's, all of theirs.
import { useCallback, useEffect, useState } from "react";
import { guestAppLinks, shareList, type AppLinkView } from "../api";
import { GUEST } from "../guest";

export function useAppLinks(drive: string, rel: string) {
  const [links, setLinks] = useState<AppLinkView[]>([]);
  const [ready, setReady] = useState<{ public: boolean; paused: boolean } | null>(
    GUEST ? { public: true, paused: false } : null,
  );
  const refresh = useCallback(() => {
    if (GUEST) {
      guestAppLinks().then(
        (r) => setLinks(r.links),
        () => {
          /* none */
        },
      );
      return;
    }
    shareList().then(
      (r) => {
        setReady({ public: !!r.funnel?.address, paused: !!r.funnel?.paused });
        setLinks((r.applinks || []).filter((l) => l.driveId === drive && (l.drivePath || "") === rel));
      },
      () => {
        /* none */
      },
    );
  }, [drive, rel]);
  useEffect(() => {
    refresh();
  }, [refresh]);
  return { links, ready, refresh };
}
