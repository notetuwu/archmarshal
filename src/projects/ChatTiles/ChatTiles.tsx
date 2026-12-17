// All the tiles of a project's chats, with the drop places at the edges of the whole area while a tab is dragged.
import { useEffect, useState } from "react";
import { canSplit, groupsOf, type Edge } from "../../code/space";
import { DRAG, type TilesCtx } from "./types";
import { NodeView } from "./NodeView";

export function ChatTiles({ ctx }: { ctx: TilesCtx }) {
  /** The tab being dragged (the tiles then show where it can be dropped), and the edge of the whole area it's over. */
  const [dragging, setDragging] = useState<string | null>(null);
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
    <div className={`cs-cols pj-tiles${groupsOf(space).length > 1 ? " many" : ""}`}>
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
              const key = e.dataTransfer.getData(DRAG);
              e.preventDefault();
              setOuter(null);
              setDragging(null);
              if (key) ctx.move(key, { edge, of: "" });
            }}
          />
        ))}
      {can && outer && <div className={`cs-drop whole ${outer}`} />}
    </div>
  );
}
