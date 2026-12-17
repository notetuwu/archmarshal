// The To-dos tab's switches: which kinds are hidden (remembered in the browser), and what's folded, apart for while
// the field filters (everything is open again when its words change).
import { useEffect, useState } from "react";
import { kept } from "../../files";
import { KIND } from "./todo-kinds";
import type { Kind } from "./todo-types";

export function useKindsOff() {
  const [off, setOff] = useState<Kind[]>(() => {
    const v = kept.get<unknown>("code-todo-off", []);
    return Array.isArray(v) ? v.filter((k): k is Kind => typeof k === "string" && k in KIND) : [];
  });
  const toggleKind = (k: Kind) =>
    setOff((o) => {
      const n = o.includes(k) ? o.filter((x) => x !== k) : [...o, k];
      kept.set("code-todo-off", n);
      return n;
    });
  return { off, toggleKind };
}

/** `shut`: the rows folded now; `fold` folds or opens one (`to`: true opens it). */
export function useTodoFolds(q: string) {
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const [foldedQ, setFoldedQ] = useState<Set<string>>(new Set());
  useEffect(() => setFoldedQ(new Set()), [q]);
  const shut = q ? foldedQ : folded,
    setShut = q ? setFoldedQ : setFolded;
  const fold = (id: string, to?: boolean) =>
    setShut((f) => {
      const n = new Set(f),
        isOpen = !f.has(id);
      if (to ?? !isOpen) n.delete(id);
      else n.add(id);
      return n;
    });
  return { shut, setShut, fold };
}
