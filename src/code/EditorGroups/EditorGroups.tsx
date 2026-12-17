// The open files of code mode, drawn: groups of tabs side by side and above each other (space.ts says how they're
// laid out), each with its tabs, its buttons and its own editor. A tab is dragged to another group's tabs, or onto a
// group's editor: its middle to join that group, an edge to get a group of its own there.
import { useEffect, useState } from "react";
import { canSplit, groupsOf, type Edge } from "../space";
import { DRAG, type EditorCtx } from "./types";
import { NodeView } from "./NodeView";

export function EditorGroups({ ctx }: { ctx: EditorCtx }) {
  /** The tab being dragged (the panes then show where it can be dropped). */
  const [dragging, setDragging] = useState<string | null>(null);
  /** The edge of the whole area the dragged tab is over. */
  const [outer, setOuter] = useState<Edge | null>(null);
  const { space } = ctx;
  const can = dragging != null && canSplit(space, dragging, "") && groupsOf(space).length > 1;
  // A drag that ends anywhere (dropped outside, Escape) is over.
  useEffect(() => {
    if (!dragging) return setOuter(null);
    const end = () => setDragging(null);
    window.addEventListener("dragend", end);
    window.addEventListener("drop", end);
    return () => {
      window.removeEventListener("dragend", end);
      window.removeEventListener("drop", end);
    };
  }, [dragging]);
  return (
    <div className="cs-cols">
      {space.root && <NodeView ctx={ctx} node={space.root} dragging={dragging} setDragging={setDragging} />}
      {can &&
        (["left", "right", "up", "down"] as Edge[]).map((edge) => (
          <div
            key={edge}
            className={`cs-outer ${edge}`}
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes(DRAG)) {
                e.preventDefault();
                if (outer !== edge) setOuter(edge);
              }
            }}
            onDragLeave={() => setOuter(null)}
            onDrop={(e) => {
              const path = e.dataTransfer.getData(DRAG);
              e.preventDefault();
              setOuter(null);
              setDragging(null);
              if (path) ctx.move(path, { edge, of: "" });
            }}
          />
        ))}
      {can && outer && <div className={`cs-drop whole ${outer}`} />}
    </div>
  );
}
