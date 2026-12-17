// The folder's files: the tree's listings, the index for finding one by name (the field above the tree, Go to a
// file), the files kept from the model, and what the project's other folders report of their files and git marks.
import { useEffect, useMemo, useRef, useState } from "react";
import { hiddenBy } from "../files";
import { findFiles, useFileIndex, useTree, type GitMark } from "../FileTree";
import { repick } from "../../commands";
import type { CodeState } from "./state";

export function useFiles({ folder, hide }: CodeState) {
  const [query, setQuery] = useState("");
  const [foundAt, setFoundAt] = useState(0);
  const [indexed, setIndexed] = useState(false);
  const [indexN, setIndexN] = useState(0);
  const tree = useTree(folder);
  const index = useFileIndex(folder, indexed, indexN);
  const [extraGit, setExtraGit] = useState<Record<string, Map<string, GitMark>>>({});
  const [extraFiles, setExtraFiles] = useState<Record<string, string[]>>({});
  const [mainOpen, setMainOpen] = useState(true);
  const isHidden = useMemo(() => (hide?.length ? hiddenBy(hide) : undefined), [hide]);
  const hiddenNow = useRef(isHidden);
  hiddenNow.current = isHidden;
  const allFiles = useMemo(() => {
    const more = Object.entries(extraFiles).flatMap(([prefix, files]) => files.map((f) => prefix + f));
    return more.length ? [...index.files, ...more] : index.files;
  }, [index.files, extraFiles]);
  const hits = useMemo(() => findFiles(query, allFiles), [query, allFiles]);
  // Go to a file (Ctrl+P) lists what's found so far, and more as the folder is looked through.
  const filesNow = useRef(allFiles),
    quickOpen = useRef(false);
  filesNow.current = allFiles;
  useEffect(() => {
    if (quickOpen.current) repick();
  }, [allFiles]);
  return {
    query,
    setQuery,
    foundAt,
    setFoundAt,
    indexed,
    setIndexed,
    setIndexN,
    tree,
    index,
    extraGit,
    setExtraGit,
    setExtraFiles,
    mainOpen,
    setMainOpen,
    isHidden,
    hiddenNow,
    hits,
    filesNow,
    quickOpen,
  };
}
export type FilesPart = ReturnType<typeof useFiles>;
