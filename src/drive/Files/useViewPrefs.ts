// How the file list is shown: its sort keys (not kept), and what's kept between visits — grid or list, grouping,
// column widths, the viewer beside the list or in a window, and the viewer's width beside it.
import { useState } from "react";
import type { DriveGroupBy, DriveSortKey } from "../../../shared/drive";
import { nextSortKeys } from "./order";
import { COLS, keep, kept, type Cols } from "./prefs";

export function useViewPrefs() {
  const [sortKeys, setSortKeys] = useState<DriveSortKey[]>([{ by: "name", dir: 1 }]);
  const [group, setGroup] = useState<DriveGroupBy>(() => kept("drive-group", "none"));
  const [grid, setGrid] = useState<boolean>(() => kept("drive-grid", false));
  const [cols, setCols] = useState<Cols>(() => ({ ...COLS, ...kept<Partial<Cols>>("drive-cols", {}) }));
  const [beside, setBeside] = useState<boolean>(() => kept("drive-beside", true));
  const [paneW, setPaneW] = useState<number>(() => kept("drive-pane", 440));
  const sortBy = (by: DriveSortKey["by"], add: boolean) => setSortKeys((p) => nextSortKeys(p, by, add));
  return {
    sortKeys,
    sortBy,
    group,
    setGroupKept: keep<DriveGroupBy>("drive-group", setGroup),
    grid,
    setGridKept: keep("drive-grid", setGrid),
    cols,
    setCols,
    beside,
    setBesideKept: keep("drive-beside", setBeside),
    paneW,
    setPaneW,
  };
}
