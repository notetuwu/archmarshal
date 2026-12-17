// The file list's order: sorted by its columns (folders first; then each sort key in turn, the name last), grouped
// by type or month, and how a click on a column's head changes the sort keys.
import type { TFunction } from "i18next";
import type { DriveEntry, DriveGroupBy, DriveSortKey } from "../../../shared/drive";
import { collator, formatDate } from "../../i18n/format";
import { typeName } from "../api";

export function sortEntries(entries: DriveEntry[] | null, sortKeys: DriveSortKey[]): DriveEntry[] {
  const c = collator();
  // (Each entry's type named once, not again in every comparison.)
  const types = new Map<DriveEntry, string>();
  const typeOf = (e: DriveEntry) => {
    let v = types.get(e);
    if (v === undefined) types.set(e, (v = typeName(e)));
    return v;
  };
  return [...(entries || [])].sort((a, b) => {
    if (a.dir !== b.dir) return a.dir ? -1 : 1;
    for (const k of sortKeys) {
      const r =
        k.by === "name"
          ? c.compare(a.name, b.name)
          : k.by === "date"
            ? a.mtime - b.mtime
            : k.by === "size"
              ? a.size - b.size
              : c.compare(typeOf(a), typeOf(b));
      if (r) return r * k.dir;
    }
    return c.compare(a.name, b.name);
  });
}

export function groupEntries(sorted: DriveEntry[], group: DriveGroupBy): { label: string; items: DriveEntry[] }[] {
  if (group === "none") return [{ label: "", items: sorted }];
  const out: { label: string; items: DriveEntry[] }[] = [];
  const byLabel = new Map<string, { label: string; items: DriveEntry[] }>(); // (each group found at once)
  for (const e of sorted) {
    const k = group === "type" ? typeName(e) : formatDate(e.mtime, { month: "long", year: "numeric" });
    const last = byLabel.get(k);
    if (last) last.items.push(e);
    else {
      const g = { label: k, items: [e] };
      byLabel.set(k, g);
      out.push(g);
    }
  }
  return out;
}

/** The sort keys after a click on a column's head: that column alone (again turns it round), or — `add`, with Ctrl —
 *  one more key (again turns that one round). */
export const nextSortKeys = (p: DriveSortKey[], by: DriveSortKey["by"], add: boolean): DriveSortKey[] =>
  add
    ? p.some((k) => k.by === by)
      ? p.map((k) => (k.by === by ? ({ ...k, dir: k.dir === 1 ? -1 : 1 } as DriveSortKey) : k))
      : [...p, { by, dir: 1 }]
    : p.length === 1 && p[0].by === by
      ? [{ by, dir: p[0].dir === 1 ? -1 : 1 }]
      : [{ by, dir: 1 }];

export const colName = (t: TFunction<"drive">, by: DriveSortKey["by"]) =>
  by === "name" ? t("cols.name") : by === "date" ? t("cols.date") : by === "type" ? t("cols.type") : t("cols.size");
