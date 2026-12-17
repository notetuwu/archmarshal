// The words of a move or a copy: what was done, and the question's title when a name is taken.
import type { TFunction } from "i18next";
import { baseName } from "../files";

/** "Moved "a.ts" to "src"", in the words for moving or copying, into the top folder or another, under its own name or a new one. */
export const placed = (t: TFunction<"code">, copy: boolean, name: string, dir: string, as: string | null) => {
  const folder = baseName(dir);
  if (copy)
    return dir
      ? as
        ? t("fileTree.placed.copiedAs", { name, folder, as })
        : t("fileTree.placed.copied", { name, folder })
      : as
        ? t("fileTree.placed.copiedTopAs", { name, as })
        : t("fileTree.placed.copiedTop", { name });
  return dir
    ? as
      ? t("fileTree.placed.movedAs", { name, folder, as })
      : t("fileTree.placed.moved", { name, folder })
    : as
      ? t("fileTree.placed.movedTopAs", { name, as })
      : t("fileTree.placed.movedTop", { name });
};
export const takenTitle = (t: TFunction<"code">, name: string, dir: string) =>
  dir ? t("fileTree.taken.title", { name, folder: baseName(dir) }) : t("fileTree.taken.titleTop", { name });
