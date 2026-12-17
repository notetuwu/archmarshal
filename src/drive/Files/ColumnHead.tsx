// A column's head in the file list: a click sorts by it (again turns it round; Ctrl+click adds it as one more key,
// numbered), and its left edge drags it wider (kept as "drive-cols").
import { ArrowDown, ArrowUp } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { DriveSortKey } from "../../../shared/drive";
import { colName } from "./order";
import { dragWidth, type Cols } from "./prefs";

export function ColumnHead({
  by,
  sortKeys,
  sortBy,
  cols,
  setCols,
}: {
  by: DriveSortKey["by"];
  sortKeys: DriveSortKey[];
  sortBy: (by: DriveSortKey["by"], add: boolean) => void;
  cols: Cols;
  setCols: React.Dispatch<React.SetStateAction<Cols>>;
}) {
  const { t } = useTranslation("drive");
  // (A column's left edge: it gets wider to the left.)
  const colGrip = (c: keyof Cols) => (
    <span
      className="dv-col-grip"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        dragWidth(
          cols[c],
          e.clientX,
          (w) => setCols((x) => ({ ...x, [c]: w })),
          () =>
            setCols((x) => {
              localStorage.setItem("drive-cols", JSON.stringify(x));
              return x;
            }),
          70,
          420,
        );
      }}
    />
  );
  const i = sortKeys.findIndex((k) => k.by === by),
    k = i >= 0 ? sortKeys[i] : null;
  return (
    <button
      type="button"
      className={`dv-col dv-col-${by}${k ? " on" : ""}`}
      title={k ? t("cols.sortedTip", { column: colName(t, by) }) : t("cols.sortTip", { column: colName(t, by) })}
      onClick={(ev) => sortBy(by, ev.ctrlKey || ev.metaKey)}
    >
      {by !== "name" && colGrip(by)}
      <span>{colName(t, by)}</span>
      {k && (k.dir === 1 ? <ArrowUp /> : <ArrowDown />)}
      {k && sortKeys.length > 1 && <sup>{i + 1}</sup>}
    </button>
  );
}
