// A branch in the branch picker's list: its name and last subject, what's to pull and push, a tick on the current one.
import { useTranslation } from "react-i18next";
import { Check, GitBranch, GitMerge, Trash2 } from "lucide-react";
import { ago } from "../../../api";
import type { GitBranch as Branch } from "../../git-types";
import type { PickMode } from "../common";

const counts = (b: { ahead?: number; behind?: number }) =>
  `${b.behind ? `${b.behind}↓` : ""}${b.ahead ? `${b.behind ? " " : ""}${b.ahead}↑` : ""}`;

export function BranchRow({ b, mode, onPick }: { b: Branch; mode: PickMode; onPick: (b: Branch) => void }) {
  const { t } = useTranslation("codeTools");
  return (
    <button
      type="button"
      role="menuitem"
      className={`menu-item${b.current && mode === "switch" ? " on" : ""}`}
      title={`${b.name}\n${b.short} ${b.subject}\n${ago(b.at)}${b.upstream ? `\n${b.gone ? t("branches.tracksGone", { upstream: b.upstream }) : t("branches.tracks", { upstream: b.upstream })}` : ""}`}
      onClick={() => onPick(b)}
    >
      {mode === "merge" ? <GitMerge /> : mode === "delete" ? <Trash2 /> : <GitBranch />}
      <span className="grow">
        {b.name}
        <small className="menu-hint"> {b.subject}</small>
      </span>
      {b.ahead || b.behind ? <span className="cap gt-ab">{counts(b)}</span> : null}
      {b.current && mode === "switch" ? <Check className="tick" /> : <span className="tick" />}
    </button>
  );
}
