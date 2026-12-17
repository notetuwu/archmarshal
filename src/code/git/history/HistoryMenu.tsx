// A commit's menu in the graph (a right click, or its ⋯): copy its id or message, make a branch from it, switch to a
// branch on it, check it out, revert it.
import { askConfirm } from "../../../Ask";
import { useTranslation } from "react-i18next";
import { Copy, GitBranch, GitBranchPlus, LogIn, Undo2 } from "lucide-react";
import { Item, Pop, type Place } from "../../git-menu";
import type { GraphCommit } from "../../git-types";
import type { Run } from "../common";

const copy = (text: string) => {
  navigator.clipboard?.writeText(text).catch(() => {
    /* not allowed */
  });
};

export function HistoryMenu({
  at,
  m,
  branch,
  run,
  close,
  onNewBranch,
}: {
  at: Place;
  m: GraphCommit;
  /** The branch you're on ("HEAD" when none). */
  branch: string;
  run: Run;
  close: () => void;
  /** Make a branch from this commit (the branch picker, asking its name). */
  onNewBranch: (from: { ref: string; label: string }) => void;
}) {
  const { t } = useTranslation("codeTools");
  const branchesHere = m.refs.filter((r) => r.kind === "branch" || (r.kind === "head" && r.name !== "HEAD"));
  return (
    <Pop at={at} onClose={close} label={t("history.moreTip")}>
      <Item
        icon={Copy}
        label={t("history.copyId")}
        hint={m.id.slice(0, 7)}
        title={m.id}
        onClick={() => {
          close();
          copy(m.id);
        }}
      />
      <Item
        icon={Copy}
        label={t("history.copyMessage")}
        onClick={() => {
          close();
          copy(m.body ? `${m.subject}\n\n${m.body}` : m.subject);
        }}
      />
      <hr />
      <Item
        icon={GitBranchPlus}
        label={t("history.createBranch")}
        title={t("history.createBranchTip")}
        onClick={() => {
          onNewBranch({ ref: m.id, label: m.id.slice(0, 7) });
          close();
        }}
      />
      {branchesHere
        .filter((r) => r.kind !== "head")
        .map((r) => (
          <Item
            key={r.name}
            icon={GitBranch}
            label={t("history.switchTo", { branch: r.name })}
            onClick={() => {
              close();
              void run("checkout", { branch: r.name }, t("git.doing.switching", { branch: r.name }));
            }}
          />
        ))}
      <Item
        icon={LogIn}
        label={t("history.checkout")}
        disabled={m.head}
        title={m.head ? t("history.checkoutHereTip") : t("history.checkoutTip")}
        onClick={() => {
          close();
          void run("checkout", { commit: m.id }, t("git.doing.checkingOut"));
        }}
      />
      <hr />
      <Item
        icon={Undo2}
        label={t("history.revert")}
        title={t("history.revertTip")}
        onClick={async () => {
          close();
          if (
            await askConfirm({
              ask: t(m.parents.length > 1 ? "history.revertMergeConfirm" : "history.revertConfirm", {
                subject: m.subject,
                id: m.id.slice(0, 7),
                branch,
              }),
              ok: t("history.revertOk"),
            })
          )
            void run("revert", { id: m.id }, t("git.doing.reverting"));
        }}
      />
    </Pop>
  );
}
