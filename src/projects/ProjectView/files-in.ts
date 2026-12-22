// The files in the code view's kept panes, read for the project's "files opened last".
/** The files in the code view's kept panes (code/space.ts's kept tree); `front`: only each pane's one in front. (Browser tabs
 *  are no files.) */
export const filesIn = (k: unknown, front = false) => pathsIn(k, front).filter((p) => !p.startsWith("web:"));

function pathsIn(k: unknown, front: boolean): string[] {
  const o = k as { tabs?: unknown; active?: unknown; kids?: unknown } | null;
  if (!o || typeof o !== "object") return [];
  if (Array.isArray(o.tabs))
    return front
      ? typeof o.active === "string"
        ? [o.active]
        : []
      : o.tabs.filter((p): p is string => typeof p === "string");
  return Array.isArray(o.kids) ? o.kids.flatMap((x) => pathsIn(x, front)) : [];
}
