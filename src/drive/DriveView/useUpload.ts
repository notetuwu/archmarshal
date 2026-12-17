// Drive's uploads into the folder on screen, with one bar for all of them (DriveView shows it over the page).
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DrivePlace } from "../../../shared/drive";
import { upload } from "../api";

export interface Uploading {
  label: string;
  frac: number;
}

/** The uploads under way (null when none), and how files go up into the folder `sel`. */
export function useUpload(sel: DrivePlace, toast: (text: string, warn?: boolean) => void, changed: () => void) {
  const { t } = useTranslation("drive");
  const [uploading, setUploading] = useState<Uploading | null>(null);
  // Files go up four at a time (a holiday's photos are hundreds), with one bar for all of them by their bytes, and one
  // word at the end — how many went up, and what didn't — instead of one for each.
  const uploadInto = useCallback(
    async (files: FileList | File[]) => {
      const all = Array.from(files);
      if (!all.length || !sel.drive) return;
      const { drive, rel } = sel;
      const total = all.reduce((n, f) => n + f.size, 0) || 1;
      const sentOf = new Map<File, number>();
      const failed: string[] = [];
      let finished = 0,
        next = 0;
      const show = () =>
        setUploading({
          label:
            all.length === 1
              ? t("drop.uploading", { name: all[0].name })
              : t("drop.uploadingMany", { done: finished, count: all.length }),
          frac: [...sentOf.values()].reduce((a, b) => a + b, 0) / total,
        });
      show();
      const worker = async () => {
        while (next < all.length) {
          const file = all[next++];
          try {
            await upload(drive, rel, file, (frac) => {
              sentOf.set(file, frac * file.size);
              show();
            });
          } catch (e) {
            failed.push(t("act.uploadFailed", { name: file.name, error: (e as Error).message }));
          }
          sentOf.set(file, file.size);
          finished++;
          show();
        }
      };
      await Promise.all(Array.from({ length: Math.min(4, all.length) }, worker));
      setUploading(null);
      const ok = all.length - failed.length;
      if (ok) toast(all.length === 1 ? t("act.uploaded", { name: all[0].name }) : t("act.uploadedMany", { count: ok }));
      if (failed.length)
        toast(
          failed.length === 1 ? failed[0] : t("act.uploadFailedSome", { count: failed.length, first: failed[0] }),
          true,
        );
      changed();
    },
    [sel, toast, changed, t],
  );
  return { uploading, uploadInto };
}
