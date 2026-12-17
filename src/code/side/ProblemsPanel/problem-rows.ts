// The Problems tab's rows: the kinds with their marks, and the list by file (the files with errors first; in a file,
// errors first, then by place), filtered by the words and the errors-only switch. Pure.
import { CircleX, Info, TriangleAlert } from "lucide-react";
import { collator } from "../../../i18n/format";
import type { Problem } from "../../lsp";

export type Sev = "error" | "warning" | "info";
/** Each kind's mark, its name (a key of the codeTools texts) and its place in the order. */
export const SEV: Record<Sev, { Icon: typeof CircleX; name: string; rank: number }> = {
  error: { Icon: CircleX, name: "problems.error", rank: 0 },
  warning: { Icon: TriangleAlert, name: "problems.warning", rank: 1 },
  info: { Icon: Info, name: "problems.hint", rank: 2 },
};
/** A problem's kind as it's listed: a server's "info" and "hint" are one, the quietest. */
export const sevOf = (p: Problem): Sev => (p.severity === "error" || p.severity === "warning" ? p.severity : "info");
/** More rows than this aren't drawn (the field narrows them down). */
export const MAX_ROWS = 1500;

export type Row =
  | { t: "file"; id: string; path: string; errors: number; n: number; open: boolean }
  | { t: "item"; id: string; p: Problem };

export function buildRows(list: Problem[], errorsOnly: boolean, q: string, folded: Set<string>) {
  const shownList = list.filter(
    (p) =>
      (!errorsOnly || p.severity === "error") &&
      (!q ||
        p.message.toLowerCase().includes(q) ||
        p.path.toLowerCase().includes(q) ||
        (p.source || "").toLowerCase().includes(q)),
  );
  const byFile = new Map<string, Problem[]>();
  for (const p of shownList) {
    const l = byFile.get(p.path);
    if (l) l.push(p);
    else byFile.set(p.path, [p]);
  }
  const files = [...byFile]
    .map(([path, l]) => ({ path, l, errors: l.filter((p) => p.severity === "error").length }))
    .sort((a, b) => Number(!a.errors) - Number(!b.errors) || collator().compare(a.path, b.path));
  const rows: Row[] = [],
    ids = new Set<string>();
  for (const f of files) {
    const id = `f:${f.path}`,
      isOpen = !folded.has(id);
    rows.push({ t: "file", id, path: f.path, errors: f.errors, n: f.l.length, open: isOpen });
    if (!isOpen) continue;
    for (const p of f.l.sort((a, b) => SEV[sevOf(a)].rank - SEV[sevOf(b)].rank || a.line - b.line || a.col - b.col)) {
      let iid = `p:${p.path}:${p.line}:${p.col}`;
      for (let n = 2; ids.has(iid); n++) iid = `p:${p.path}:${p.line}:${p.col}#${n}`;
      ids.add(iid);
      rows.push({ t: "item", id: iid, p });
    }
  }
  return { rows, shown: shownList.length };
}
