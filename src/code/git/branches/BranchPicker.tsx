// The branch picker of the Source control tab (the branch's name at its top, and the ⋯ menu's branch entries): a .menu
// with a find field, as the model menu has, listing the local branches and the remote ones. What a pick does depends
// on why it was opened: switch to it, merge it into the branch you're on, delete it, or make a new branch from it. A
// new branch's name, and a new name for the current one, are typed into the same menu (BranchName.tsx).
import { askConfirm } from "../../../Ask";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pop, type Place } from "../../git-menu";
import { gitBranches, type GitBranch as Branch, type GitStatus } from "../../git-types";
import type { PickMode, Run } from "../common";
import { BranchList } from "./BranchList";
import { BranchName } from "./BranchName";

export function BranchPicker({
  root,
  status,
  at,
  mode: first,
  from: firstFrom,
  onClose,
  run,
}: {
  root: string;
  status: GitStatus;
  at: Place;
  mode: PickMode;
  /** For a new branch: what it starts from (a branch's name or a commit), when not the current one. */
  from?: { ref: string; label: string };
  onClose: () => void;
  run: Run;
}) {
  const { t } = useTranslation("codeTools");
  const [mode, setMode] = useState(first);
  const [from, setFrom] = useState(firstFrom);
  const [list, setList] = useState<Branch[] | null>(null);
  const [error, setError] = useState("");
  const [find, setFind] = useState("");
  const [name, setName] = useState(first === "rename" ? status.branch : "");
  useEffect(() => {
    gitBranches(root).then(
      (b) => setList(b.branches),
      (e) => setError((e as Error).message),
    );
  }, [root]);

  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = useMemo(
    () =>
      (list || []).filter(
        (b) =>
          words.every((w) => b.name.toLowerCase().includes(w)) &&
          (mode === "delete" ? !b.remote && !b.current : mode === "merge" ? !b.current : true),
      ),
    [list, find, mode],
  ); // eslint-disable-line react-hooks/exhaustive-deps
  const local = shown.filter((b) => !b.remote),
    remote = shown.filter((b) => b.remote);

  const pick = async (b: Branch) => {
    if (mode === "from") {
      setFrom({ ref: b.name, label: b.name });
      setMode("name");
      setName("");
      return;
    }
    onClose();
    if (mode === "switch") {
      if (!b.current) await run("checkout", { branch: b.name }, t("git.doing.switching", { branch: b.name }));
    } else if (mode === "merge") await run("merge", { name: b.name }, t("git.doing.merging", { branch: b.name }));
    else if (mode === "delete") {
      if (
        !(await askConfirm({
          ask: t("branches.deleteConfirm", { branch: b.name }),
          ok: t("common:actions.delete"),
          danger: true,
        }))
      )
        return;
      // Not merged anywhere: asked again, plainly, before it's forced.
      const r = await run("delete", { name: b.name }, t("git.doing.deleting", { branch: b.name }), {
        unless: /no other branch has/,
      });
      if (
        r !== true &&
        /no other branch has/.test(r) &&
        (await askConfirm({
          ask: t("branches.forceDeleteConfirm", { branch: b.name }),
          ok: t("common:actions.delete"),
          danger: true,
        }))
      )
        await run("delete", { name: b.name, force: true }, t("git.doing.deleting", { branch: b.name }));
    }
  };
  const make = async () => {
    const n = name.trim();
    if (!n) return;
    onClose();
    if (mode === "rename") await run("rename", { name: n }, t("git.doing.renaming"));
    else await run("branch", { name: n, ...(from ? { from: from.ref } : {}) }, t("git.doing.creating", { branch: n }));
  };

  const title = {
    switch: t("branches.switchTitle"),
    merge: t("branches.mergeTitle", { branch: status.branch || "HEAD" }),
    delete: t("branches.deleteTitle"),
    from: t("branches.fromTitle"),
    name: t("branches.nameTitle"),
    rename: t("branches.renameTitle", { branch: status.branch }),
  }[mode];
  if (mode === "name" || mode === "rename")
    return (
      <BranchName
        at={at}
        onClose={onClose}
        title={title}
        mode={mode}
        name={name}
        setName={setName}
        fromLabel={from?.label || status.branch || status.head}
        current={status.branch}
        make={make}
      />
    );
  return (
    <Pop at={at} onClose={onClose} label={title} className="gt-branches">
      <div className="menu-head">
        <span>{title}</span>
      </div>
      <input
        className="menu-find"
        autoFocus
        placeholder={t("branches.findPlaceholder")}
        value={find}
        spellCheck={false}
        aria-label={t("branches.findPlaceholder")}
        onChange={(e) => setFind(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            const b = local[0] || remote[0];
            if (b) void pick(b);
            else if (mode === "switch" && find.trim()) {
              setName(find.trim());
              setMode("name");
            }
          }
        }}
      />
      <BranchList
        status={status}
        mode={mode}
        list={list}
        error={error}
        find={find}
        local={local}
        remote={remote}
        onPick={(b) => void pick(b)}
        onNew={() => {
          setName(find.trim());
          setFrom(undefined);
          setMode("name");
        }}
        onFrom={() => {
          setFind("");
          setMode("from");
        }}
      />
    </Pop>
  );
}
