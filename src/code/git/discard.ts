// Throwing changes away in the Source control tab: asked first (in words that say what's lost: untracked files are
// deleted, to the Recycle Bin on Windows), then done, then said in a toast.
import { askConfirm } from "../../Ask";
import type { TFunction } from "i18next";
import { baseName } from "../files";
import type { GitFile, GitStatus } from "../git-types";
import { BIN, type Run } from "./common";

export async function discard(
  list: GitFile[],
  all: boolean,
  o: { st: GitStatus; run: Run; tell: (t: string) => void; t: TFunction<"codeTools"> },
) {
  const { st, run, tell, t } = o;
  const fresh = list.filter((c) => c.x === "U"),
    one = list.length === 1 ? baseName(list[0].path) : "";
  const staged = list.filter((c) => st.staged.some((s) => s.path === c.path)).length;
  const ask = one
    ? fresh.length
      ? BIN
        ? t("git.discard.untrackedBinConfirm", { file: one })
        : t("git.discard.untrackedConfirm", { file: one })
      : staged
        ? t("git.discard.stagedConfirm", { file: one })
        : t("git.discard.oneConfirm", { file: one })
    : [
        t("git.discard.manyConfirm", { count: list.length }),
        ...(fresh.length
          ? [
              BIN
                ? t("git.discard.manyUntrackedBin", { count: fresh.length })
                : t("git.discard.manyUntracked", { count: fresh.length }),
            ]
          : []),
        ...(staged ? [t("git.discard.manyStaged")] : []),
      ].join(" ");
  if (
    !(await askConfirm({
      ask,
      ok: fresh.length && one ? t("common:actions.delete") : t("common:ask.discard"),
      danger: true,
    }))
  )
    return;
  const ok = await run(
    "discard",
    { ...(all ? { all: true } : { paths: list.map((c) => c.path) }), untracked: fresh.map((c) => c.path) },
    t("git.doing.discarding"),
  );
  if (ok === true)
    tell(
      one
        ? fresh.length
          ? t("git.discard.deletedToast", { file: one })
          : t("git.discard.oneToast", { file: one })
        : t("git.discard.manyToast", { count: list.length }),
    );
}
