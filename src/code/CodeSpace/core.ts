// Puts code mode's place together: its state, then each part's hook in the order the parts were written (their
// effects run in that order), into one object (`Core`) that the view and the parts it draws read.
import type { CodeSpaceProps } from "./common";
import { editorCtx } from "./editorCtx";
import type { WithMarks } from "./stages";
import { useCodeState } from "./state";
import { useAutoSave } from "./useAutoSave";
import { useCodeCommands } from "./useCodeCommands";
import { useDisk } from "./useDisk";
import { useEditors } from "./useEditors";
import { useFiles } from "./useFiles";
import { useFolders } from "./useFolders";
import { useFolderSwitch } from "./useFolderSwitch";
import { useFollow } from "./useFollow";
import { useGitMarks } from "./useGitMarks";
import { useLoadDoc } from "./useLoadDoc";
import { useNav } from "./useNav";
import { useOpeners } from "./useOpeners";
import { usePanelParts } from "./usePanelParts";
import { useOpenFile } from "./useOpenFile";
import { useSave } from "./useSave";
import { useSideTabs } from "./useSideTabs";
import { useWatch } from "./useWatch";
import { useWidths } from "./useWidths";

export function useCore(p: CodeSpaceProps) {
  const s = useCodeState(p);
  const parts = { ...s, ...useFolders(s), ...useWidths(s), ...useFiles(s), ...useSideTabs(p.office, p.inside) };
  const base = { ...parts, ...usePanelParts(parts) };
  const editors = { ...base, ...useEditors(base) };
  const withEditors = { ...editors, ...useLoadDoc(editors) };
  const withOpen = { ...withEditors, ...useOpenFile(withEditors) };
  useFolderSwitch(withOpen);
  const withSave = { ...withOpen, ...useSave(withOpen), ...useDisk(withOpen) };
  useWatch(withSave);
  const withMarks: WithMarks = {
    ...withSave,
    ...useGitMarks(withSave),
    ...useAutoSave(withSave),
    ...useNav(withSave),
  };
  // What the editor's hooks (useEditors) call: always the current ones.
  const { fn, took, typed, openFile, say, openAt, jumped } = withMarks;
  fn.current = {
    took,
    typed,
    display: (path) => {
      took();
      openFile(path, { pin: true, focus: true });
    },
    say,
    openAt,
    jumped,
  };
  const withFollow = { ...withMarks, ...useFollow(withMarks), ...useOpeners(withMarks) };
  const withCtx = { ...withFollow, ctx: editorCtx(withFollow) };
  const changes = withCtx.git?.repo ? withCtx.git.changes.length : 0;
  return { ...withCtx, ...useCodeCommands(withCtx), changes };
}
export type Core = ReturnType<typeof useCore>;
