// The ⋯ menu of the Source control tab: pull, push, fetch, sync, stash and pop, the branch actions, abort, refresh.
import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import {
  Archive,
  ArchiveRestore,
  ArrowDownToLine,
  ArrowDownUp,
  ArrowUpFromLine,
  CloudDownload,
  GitBranch,
  GitBranchPlus,
  GitMerge,
  OctagonX,
  Pencil,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { Item, Pop, type Place } from "../git-menu";
import type { GitStatus } from "../git-types";
import { ABORT_KEY, type PickMode, type Run } from "./common";
import type { Facts } from "./facts";

export function MoreMenu({
  at,
  close,
  st,
  f,
  busy,
  run,
  message,
  pushing,
  picker,
  branchBtn,
  abort,
  look,
}: {
  at: Place;
  close: () => void;
  st: GitStatus;
  f: Facts;
  busy: string;
  run: Run;
  message: string;
  pushing: string;
  picker: (mode: PickMode, el?: Element | null) => void;
  branchBtn: RefObject<HTMLButtonElement | null>;
  abort: () => void;
  look: () => void;
}) {
  const { t } = useTranslation("codeTools");
  const { any, canPush, where } = f;
  return (
    <Pop at={at} onClose={close} label={t("git.moreTip")}>
      <Item
        icon={ArrowDownToLine}
        label={t("git.pull.label")}
        hint={st.behind ? `${st.behind}↓` : ""}
        disabled={!st.upstream || st.gone || !!busy}
        title={st.upstream ? t("git.pull.tip", { upstream: st.upstream }) : t("git.pull.noUpstreamTip")}
        onClick={() => {
          close();
          void run("pull", {}, t("git.doing.pulling"));
        }}
      />
      <Item
        icon={ArrowUpFromLine}
        label={st.upstream && !st.gone ? t("git.push.label") : t("git.publish.label")}
        hint={st.ahead ? `${st.ahead}↑` : ""}
        disabled={!canPush || !!busy}
        title={
          !canPush
            ? st.remotes.length
              ? t("git.push.noBranchTip")
              : t("git.push.noRemoteTip")
            : st.upstream
              ? t("git.push.tip", { upstream: st.upstream })
              : t("git.publish.remoteTip", { branch: st.branch })
        }
        onClick={() => {
          close();
          void run("push", {}, pushing);
        }}
      />
      <Item
        icon={CloudDownload}
        label={t("git.fetch.label")}
        disabled={!st.remotes.length || !!busy}
        title={t("git.fetch.tip")}
        onClick={() => {
          close();
          void run("fetch", {}, t("git.doing.fetching"));
        }}
      />
      <Item
        icon={ArrowDownUp}
        label={t("git.sync.menu")}
        disabled={!canPush || !!busy}
        title={t("git.sync.menuTip")}
        onClick={() => {
          close();
          void run("sync", {}, t("git.doing.syncing"));
        }}
      />
      <hr />
      <Item
        icon={Archive}
        label={t("git.stash.label")}
        disabled={!any || st.unborn || !!busy}
        title={t("git.stash.tip")}
        onClick={() => {
          close();
          void run("stash", { message: message.trim().split("\n")[0] }, t("git.doing.stashing"));
        }}
      />
      <Item
        icon={ArchiveRestore}
        label={t("git.pop.label")}
        hint={st.stashes ? String(st.stashes) : ""}
        disabled={!st.stashes || !!busy}
        title={st.stashes ? t("git.pop.tip") : t("git.pop.noneTip")}
        onClick={() => {
          close();
          void run("pop", {}, t("git.doing.popping"));
        }}
      />
      <hr />
      <Item
        icon={GitBranch}
        label={t("git.branch.switch")}
        disabled={!!busy}
        onClick={() => picker("switch", branchBtn.current)}
      />
      <Item
        icon={GitBranchPlus}
        label={t("git.branch.create")}
        disabled={!!busy || st.unborn}
        title={st.unborn ? t("git.branch.createUnbornTip") : t("git.branch.createTip", { ref: where })}
        onClick={() => picker("name", branchBtn.current)}
      />
      <Item
        icon={Pencil}
        label={t("git.branch.rename")}
        disabled={!!busy || st.detached}
        onClick={() => picker("rename", branchBtn.current)}
      />
      <Item
        icon={GitMerge}
        label={t("git.branch.merge")}
        disabled={!!busy || st.unborn || !!st.doing}
        onClick={() => picker("merge", branchBtn.current)}
      />
      <Item
        icon={Trash2}
        label={t("git.branch.delete")}
        disabled={!!busy}
        onClick={() => picker("delete", branchBtn.current)}
      />
      {st.doing && (
        <>
          <hr />
          <Item
            icon={OctagonX}
            label={t(ABORT_KEY[st.doing])}
            disabled={!!busy}
            onClick={() => {
              close();
              abort();
            }}
          />
        </>
      )}
      <hr />
      <Item
        icon={RefreshCw}
        label={t("common:actions.refresh")}
        onClick={() => {
          close();
          look();
        }}
      />
    </Pop>
  );
}
