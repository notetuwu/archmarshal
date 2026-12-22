// Whether the project's own side bar stands in the left bar's place (../projects/inside.ts), and going back out to the
// left bar without leaving the page.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_LAYOUT } from "../../shared/theme";
import type { Inside } from "../projects/inside";
import { kept } from "../code/files";
import { loadProjectView } from "./views";
import type { Frame } from "./useFrame";

export function useInside(f: Frame) {
  const { settings, view, projects, terms, chats } = f;
  const { pj, projectShow } = projects;
  const [out, setOut] = useState(false);
  // (Any going somewhere ends it: picking the same project again too, which makes a new view.)
  useEffect(() => setOut(false), [view, projectShow]);
  const layout = settings?.theme.layout || DEFAULT_LAYOUT;
  const calling = (project: string) => {
    const id = Object.keys(pj.runs).find(
      (c) => ["waiting", "error"].includes(pj.runs[c].state) && pj.byChat.get(c)?.project !== project,
    );
    return id ? pj.byChat.get(id)?.title || chats.find((c) => c.id === id)?.title || pj.runs[id].doing || "…" : "";
  };
  // The left bar stays until the project's own can stand in its place: its page may still have to be fetched. (From
  // one project to another, the place is held by an empty bar: ProjectView.tsx.)
  const [ready, setReady] = useState<string[]>([]);
  const onReady = useCallback(
    (id: string, on: boolean) => setReady((all) => [...all.filter((x) => x !== id), ...(on ? [id] : [])]),
    [],
  );
  const was = useRef(false);
  const inside = layout.side === "project" && view.kind === "project" && !!projects.shownProject && !out;
  const on = inside && (was.current || ready.includes(projects.shownProject!.id));
  useEffect(() => {
    was.current = on;
  });
  // (Fetched ahead, once the page is up.)
  useEffect(() => {
    const timer = setTimeout(() => void loadProjectView(), 1200);
    return () => clearTimeout(timer);
  }, []);
  const value: Inside = useMemo(
    () => ({
      layout,
      out,
      goOut: () => setOut(true),
      calling,
      termOpen: terms.termOpen,
      onTerm: terms.toggleTerm,
      onReady,
      onSettings: () => f.openSettings(),
    }),
    [layout, out, pj.runs, pj.byChat, chats, terms.termOpen], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // (Both bars are as wide, so nothing beside them moves when one takes the other's place.)
  const width = layout.side === "project" ? `${kept.get("code-side-w", 250) + 1}px` : undefined;
  return { value, on, width };
}
