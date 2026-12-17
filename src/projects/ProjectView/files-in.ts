// The files in the code view's kept panes, read for the project's "files opened last".
/** The files in the code view's kept panes (code/space.ts's kept tree); `front`: only each pane's one in front. */
export function filesIn(k: unknown, front = false): string[] {
  const o = k as { tabs?: unknown; active?: unknown; kids?: unknown } | null;
  if (!o || typeof o !== "object") return [];
  if (Array.isArray(o.tabs))
    return front
      ? typeof o.active === "string"
        ? [o.active]
        : []
      : o.tabs.filter((p): p is string => typeof p === "string");
  return Array.isArray(o.kids) ? o.kids.flatMap((x) => filesIn(x, front)) : [];
}
