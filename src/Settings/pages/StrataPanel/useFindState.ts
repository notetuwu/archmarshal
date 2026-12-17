// What Strata's Find tab keeps while the page is open (also while the Installed tab shows): what's typed, the families
// open, the builds of Hugging Face asked for, and a model checked by name.
import { useState } from "react";
import { post } from "../../../api";
import type { HfFile, Plan } from "./types";

export function useFindState() {
  const [q, setQ] = useState("");
  const [plan, setPlan] = useState<Plan | "loading" | null>(null);
  /** The model browser: what's typed to narrow it, and the families open in it. */
  const [find, setFind] = useState("");
  const [open, setOpen] = useState<string[]>(["qwen4-35b-a3b"]);
  /** Builds others made: each repository's files once asked, the one being asked, and a repository typed in. */
  const [hf, setHf] = useState<Record<string, HfFile[] | "loading" | { error: string }>>({});
  const [hfOpen, setHfOpen] = useState<string[]>([]);
  const [repoTyped, setRepoTyped] = useState("");
  const listHf = (repo: string) => {
    setHf((h) => ({ ...h, [repo]: "loading" }));
    post<{ repo: string; files: HfFile[] }>("/api/strata/hf/list", { repo }).then(
      (r) => setHf((h) => ({ ...h, [repo]: r.files })),
      (e) => setHf((h) => ({ ...h, [repo]: { error: (e as Error).message } })),
    );
  };
  const toggleHf = (repo: string) => {
    setHfOpen((all) => (all.includes(repo) ? all.filter((x) => x !== repo) : [...all, repo]));
    if (!hf[repo] || (typeof hf[repo] === "object" && "error" in (hf[repo] as object))) listHf(repo);
  };
  return {
    q,
    setQ,
    plan,
    setPlan,
    find,
    setFind,
    open,
    setOpen,
    hf,
    hfOpen,
    setHfOpen,
    listHf,
    toggleHf,
    repoTyped,
    setRepoTyped,
  };
}
export type FindState = ReturnType<typeof useFindState>;
