// The menu at the Commit button's right: Commit, Commit (Amend), Commit & Push, Commit & Sync, and Review changes.
import { useTranslation } from "react-i18next";
import { ArrowDownUp, ArrowUpFromLine, Check, Pencil, ScanEye } from "lucide-react";
import { Item, Pop, type Place } from "../git-menu";
import type { GitStatus } from "../git-types";
import type { Rev } from "./common";
import type { Facts } from "./facts";

export type CommitHow = "commit" | "amend" | "push" | "sync";

export function CommitMenu({
  at,
  close,
  st,
  f,
  commit,
  rev,
  reviewIt,
}: {
  at: Place;
  close: () => void;
  st: GitStatus;
  f: Facts;
  commit: (how: CommitHow) => Promise<void>;
  rev: Rev | null;
  reviewIt: () => Promise<void>;
}) {
  const { t } = useTranslation("codeTools");
  const { any, toCommit, hasMsg, canPush } = f;
  return (
    <Pop at={at} onClose={close} label={t("git.commit.moreTip")}>
      <Item
        icon={Check}
        label={t("git.commit.label")}
        hint="Ctrl+Enter"
        disabled={!toCommit || !hasMsg}
        title={t("git.commit.menuTip")}
        onClick={() => {
          close();
          void commit("commit");
        }}
      />
      <Item
        icon={Pencil}
        label={t("git.commit.amend")}
        disabled={st.unborn}
        title={t("git.commit.amendTip")}
        onClick={() => {
          close();
          void commit("amend");
        }}
      />
      <Item
        icon={ArrowUpFromLine}
        label={t("git.commit.push")}
        disabled={!toCommit || !hasMsg || !canPush}
        onClick={() => {
          close();
          void commit("push");
        }}
      />
      <Item
        icon={ArrowDownUp}
        label={t("git.commit.sync")}
        disabled={!toCommit || !hasMsg || !canPush}
        onClick={() => {
          close();
          void commit("sync");
        }}
      />
      <hr />
      <Item
        icon={ScanEye}
        label={rev?.working ? t("git.review.stop") : t("git.review.label")}
        disabled={!rev?.working && !any}
        title={rev?.working ? undefined : t("git.review.menuTip")}
        onClick={() => {
          close();
          void reviewIt();
        }}
      />
    </Pop>
  );
}
