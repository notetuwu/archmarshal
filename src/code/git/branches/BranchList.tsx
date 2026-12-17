// The list of the branch picker: in switch mode first the ways to a new branch, then the local branches and the
// remote ones (BranchRow.tsx), or why there are none.
import { useTranslation } from "react-i18next";
import { GitBranchPlus, LoaderCircle } from "lucide-react";
import type { GitBranch as Branch, GitStatus } from "../../git-types";
import type { PickMode } from "../common";
import { BranchRow } from "./BranchRow";

export function BranchList({
  status,
  mode,
  list,
  error,
  find,
  local,
  remote,
  onPick,
  onNew,
  onFrom,
}: {
  status: GitStatus;
  mode: PickMode;
  list: Branch[] | null;
  error: string;
  find: string;
  /** The local and the remote branches shown (what's found, for this mode). */
  local: Branch[];
  remote: Branch[];
  onPick: (b: Branch) => void;
  /** A new branch from the current one (its name typed next). */
  onNew: () => void;
  /** A new branch from one picked first. */
  onFrom: () => void;
}) {
  const { t } = useTranslation("codeTools");
  const row = (b: Branch) => <BranchRow key={(b.remote ? "r:" : "l:") + b.name} b={b} mode={mode} onPick={onPick} />;
  return (
    <div className="menu-list">
      {mode === "switch" && (
        <>
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            title={t("git.branch.createTip", { ref: status.branch || status.head })}
            onClick={onNew}
          >
            <GitBranchPlus />
            <span className="grow">{t("git.branch.create")}</span>
          </button>
          <button type="button" role="menuitem" className="menu-item" title={t("branches.fromTip")} onClick={onFrom}>
            <GitBranchPlus />
            <span className="grow">{t("branches.fromTitle")}</span>
          </button>
        </>
      )}
      {error && <div className="menu-ask warn">{error}</div>}
      {!list && !error && (
        <div className="menu-empty">
          <LoaderCircle className="spin" /> {t("branches.loading")}
        </div>
      )}
      {list && local.length > 0 && (
        <>
          <div className="menu-head">
            <span>{t("branches.local")}</span>
          </div>
          {local.map(row)}
        </>
      )}
      {list && remote.length > 0 && (
        <>
          <div className="menu-head">
            <span>{t("branches.remote")}</span>
          </div>
          {remote.map(row)}
        </>
      )}
      {list && !local.length && !remote.length && (
        <div className="menu-empty">
          {find
            ? t("branches.noMatch")
            : mode === "delete"
              ? t("branches.noneToDelete")
              : mode === "merge"
                ? t("branches.noneToMerge")
                : t("branches.none")}
        </div>
      )}
    </div>
  );
}
